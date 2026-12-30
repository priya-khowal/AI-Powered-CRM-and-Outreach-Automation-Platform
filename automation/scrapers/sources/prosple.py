"""Prosple India scraper (BE-85).

The scraper prefers schema.org JobPosting JSON-LD because it is less coupled
to presentation markup. A conservative HTML-card fallback supports pages that
publish listings without structured data. It never attempts to bypass access
controls, authentication, or CAPTCHAs.
"""

from __future__ import annotations

import json
import logging
from html.parser import HTMLParser
from typing import Any, Dict, Iterable, List, Optional
from urllib.parse import urljoin

import requests

from automation.scrapers.base import BaseScraper
from automation.scrapers.normalizer import normalize_experience, normalize_location

logger = logging.getLogger(__name__)


class _Node:
    """Small HTML node used to avoid adding a parser dependency."""

    def __init__(self, tag: str, attrs: Iterable[tuple]) -> None:
        self.tag = tag.lower()
        self.attrs = dict(attrs)
        self.children: List[Any] = []

    def text(self) -> str:
        parts: List[str] = []
        for child in self.children:
            parts.append(child.text() if isinstance(child, _Node) else child)
        return " ".join(" ".join(parts).split())

    def descendants(self) -> Iterable["_Node"]:
        for child in self.children:
            if isinstance(child, _Node):
                yield child
                yield from child.descendants()


class _TreeParser(HTMLParser):
    """Build a minimal tolerant tree for extracting listing cards."""

    VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input",
                 "link", "meta", "param", "source", "track", "wbr"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = _Node("document", [])
        self.stack = [self.root]
        self.json_ld: List[str] = []

    def handle_starttag(self, tag: str, attrs: list) -> None:
        node = _Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag.lower() not in self.VOID_TAGS:
            self.stack.append(node)

    def handle_startendtag(self, tag: str, attrs: list) -> None:
        self.stack[-1].children.append(_Node(tag, attrs))

    def handle_endtag(self, tag: str) -> None:
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag.lower():
                del self.stack[index:]
                break

    def handle_data(self, data: str) -> None:
        self.stack[-1].children.append(data)


def _walk_json(value: Any) -> Iterable[dict]:
    """Yield JSON objects that represent JobPosting records."""
    if isinstance(value, list):
        for item in value:
            yield from _walk_json(item)
    elif isinstance(value, dict):
        types = value.get("@type", [])
        if isinstance(types, str):
            types = [types]
        if any(str(item).lower() == "jobposting" for item in types):
            yield value
        graph = value.get("@graph")
        if graph is not None:
            yield from _walk_json(graph)
        for key in ("itemListElement", "mainEntity", "mainEntityOfPage"):
            if key in value:
                yield from _walk_json(value[key])


def _plain_text(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, str):
        result = " ".join(value.split())
        return result or None
    if isinstance(value, dict):
        return _plain_text(value.get("name") or value.get("value") or value.get("text"))
    if isinstance(value, list):
        values = [_plain_text(item) for item in value]
        values = [item for item in values if item]
        return ", ".join(values) or None
    return str(value)


def _location_from_job(job: dict) -> Optional[str]:
    locations = job.get("jobLocation") or job.get("applicantLocationRequirements")
    if isinstance(locations, dict):
        locations = [locations]
    names = []
    for location in locations or []:
        address = location.get("address", location) if isinstance(location, dict) else location
        if isinstance(address, dict):
            parts = [address.get(k) for k in ("addressLocality", "addressRegion", "addressCountry")]
            name = ", ".join(str(part) for part in parts if part)
        else:
            name = _plain_text(address)
        if name and name not in names:
            names.append(name)
    return ", ".join(names) or None


def _salary_from_job(job: dict) -> Optional[str]:
    salary = job.get("baseSalary")
    if not isinstance(salary, dict):
        return _plain_text(salary)
    value = salary.get("value")
    currency = salary.get("currency") or ""
    if isinstance(value, dict):
        minimum, maximum = value.get("minValue"), value.get("maxValue")
        unit = value.get("unitText")
        if minimum is not None and maximum is not None:
            amount = f"{minimum} - {maximum}"
        else:
            amount = _plain_text(value.get("value") or minimum or maximum)
        return " ".join(str(part) for part in (currency, amount, unit) if part) or None
    return " ".join(str(part) for part in (currency, _plain_text(value)) if part) or None


def _experience_from_job(job: dict) -> Optional[str]:
    value = job.get("experienceRequirements") or job.get("qualifications")
    if isinstance(value, dict):
        value = value.get("monthsOfExperience") or value.get("description") or value.get("value")
        if isinstance(value, (int, float)):
            return f"{value / 12:g} years"
    return _plain_text(value)


class ProspleScraper(BaseScraper):
    """Extract publicly available graduate and internship listings from Prosple."""

    def __init__(self, source_id: str = "prosple", base_url: str = "https://in.prosple.com/graduate-jobs-and-internships", snapshot_dir: str = "snapshots"):
        super().__init__(source_id, base_url, snapshot_dir)

    def fetch(self, url: str) -> str:
        """Fetch a public listing page; access restrictions are not circumvented."""
        try:
            response = requests.get(
                url,
                timeout=20,
                headers={"User-Agent": "Mozilla/5.0 (compatible; ProspleScraper/1.0)"},
            )
            response.raise_for_status()
            return response.text
        except requests.exceptions.HTTPError as exc:
            status = getattr(exc.response, "status_code", None)
            if status == 429:
                from automation.scrapers.base import RateLimitedError
                raise RateLimitedError(str(exc)) from exc
            if status == 403:
                from automation.scrapers.base import AccessDeniedError
                raise AccessDeniedError(str(exc)) from exc
            raise

    def _record(self, *, title: Optional[str], organization: Optional[str],
                description: Optional[str], location: Optional[str],
                salary: Optional[str], experience: Optional[str],
                source_url: Optional[str]) -> Optional[Dict[str, Any]]:
        if not title or not source_url:
            return None
        bounds = normalize_experience(experience)
        return {
            "organization_name": organization,
            "title": title,
            "description": description,
            "experience_min": bounds[0] if bounds else None,
            "experience_max": bounds[1] if bounds else None,
            "salary_text": salary,
            "location": normalize_location(location),
            "source_url": urljoin(self.base_url, source_url),
            "source_name": "prosple",
        }

    def _parse_json_ld(self, root: _Node) -> List[Dict[str, Any]]:
        records = []
        for node in root.descendants():
            if node.tag != "script" or node.attrs.get("type", "").lower() != "application/ld+json":
                continue
            try:
                payload = json.loads(node.text())
            except (TypeError, ValueError):
                logger.debug("Ignoring invalid Prosple JSON-LD block.")
                continue
            for job in _walk_json(payload):
                organization = job.get("hiringOrganization")
                organization_name = _plain_text(organization)
                if isinstance(organization, dict):
                    organization_name = _plain_text(organization.get("name"))
                identifier = job.get("url") or job.get("mainEntityOfPage")
                if isinstance(identifier, dict):
                    identifier = identifier.get("@id") or identifier.get("url")
                record = self._record(
                    title=_plain_text(job.get("title")),
                    organization=organization_name,
                    description=_plain_text(job.get("description")),
                    location=_location_from_job(job),
                    salary=_salary_from_job(job),
                    experience=_experience_from_job(job),
                    source_url=_plain_text(identifier),
                )
                if record:
                    records.append(record)
        return records

    def _parse_cards(self, root: _Node) -> List[Dict[str, Any]]:
        records = []
        for node in root.descendants():
            classes = str(node.attrs.get("class", "")).lower()
            if node.tag not in {"article", "li", "div"}:
                continue
            if not any(token in classes for token in ("job-card", "job-listing", "graduate-job", "opportunity-card")):
                continue
            descendants = list(node.descendants())
            title_node = next((item for item in descendants if item.tag in {"h2", "h3"}), None)
            link = next((item for item in descendants if item.tag == "a" and item.attrs.get("href")), None)
            if title_node is None or link is None:
                continue
            text = node.text()
            organization_node = next((item for item in descendants if "company" in str(item.attrs.get("class", "")).lower()), None)
            location_node = next((item for item in descendants if "location" in str(item.attrs.get("class", "")).lower()), None)
            salary_node = next((item for item in descendants if "salary" in str(item.attrs.get("class", "")).lower()), None)
            experience_node = next((item for item in descendants if "experience" in str(item.attrs.get("class", "")).lower()), None)
            description = text.replace(title_node.text(), "", 1).strip() or None
            record = self._record(
                title=title_node.text(),
                organization=organization_node.text() if organization_node else None,
                description=description,
                location=location_node.text() if location_node else None,
                salary=salary_node.text() if salary_node else None,
                experience=experience_node.text() if experience_node else None,
                source_url=link.attrs["href"],
            )
            if record:
                records.append(record)
        return records

    def parse(self, content: str) -> List[Dict[str, Any]]:
        """Parse structured listings and HTML cards, then deduplicate them."""
        if not content or not content.strip():
            return []
        parser = _TreeParser()
        parser.feed(content)
        parser.close()
        # A page can mix structured JobPosting data with cards that do not
        # expose JSON-LD. Parse both sources so the presence of one JSON-LD
        # record does not hide other public listings on the same page.
        records = self._parse_json_ld(parser.root)
        records.extend(self._parse_cards(parser.root))
        unique = []
        seen = set()
        for record in records:
            key = (record["source_url"], record["title"])
            if key not in seen:
                seen.add(key)
                unique.append(record)
        return unique


from automation.scrapers.registry import register_scraper

register_scraper("prosple", ProspleScraper)

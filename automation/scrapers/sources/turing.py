"""
Turing Public Jobs Scraper (BE-83).
Extracts publicly available remote developer job listings.
"""

import logging
from typing import Any, Dict, List
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from automation.scrapers.base import BaseScraper
from automation.scrapers.registry import register_scraper

logger = logging.getLogger(__name__)


class TuringScraper(BaseScraper):

    def __init__(self, source_id: str, base_url: str):
        super().__init__(source_id, base_url)

    def fetch(self, url: str) -> str:
        """Fetch publicly accessible Turing job listings."""

        try:
            response = requests.get(
                url,
                headers={
                    "User-Agent": "Mozilla/5.0"
                },
                timeout=20,
            )

            if response.status_code == 429:
                from automation.scrapers.base import RateLimitedError
                raise RateLimitedError("Turing rate limit reached.")

            if response.status_code == 403:
                from automation.scrapers.base import AccessDeniedError
                raise AccessDeniedError("Turing access denied.")

            response.raise_for_status()
            return response.text

        except requests.Timeout as exc:
            from automation.scrapers.base import NetworkTimeoutError
            raise NetworkTimeoutError(str(exc)) from exc
    def parse(self, content: str) -> List[Dict[str, Any]]:
        """Extract standardized job information from HTML."""

        import re

        soup = BeautifulSoup(content, "html.parser")
        jobs = []

        job_cards = soup.select(
            "article, .job-card, .job-listing, [data-testid='job-card']"
        )

        for card in job_cards:

            title_element = card.select_one("h1, h2, h3, .job-title")

            if not title_element:
                continue

            title = title_element.get_text(" ", strip=True)

            description_element = card.select_one(
                ".description, .job-description, p"
            )

            description = (
                description_element.get_text(" ", strip=True)
                if description_element
                else card.get_text(" ", strip=True)
            )

            organization_element = card.select_one(
                ".company, .company-name, .organization"
            )

            organization = (
                organization_element.get_text(" ", strip=True)
                if organization_element
                else "Turing"
            )

            link_element = card.select_one("a[href]")

            source_url = (
                urljoin(self.base_url, link_element["href"])
                if link_element
                else self.base_url
            )

            experience_element = card.select_one(".experience")
            salary_element = card.select_one(".salary")

            experience_min = None
            experience_max = None

            if experience_element:
                match = re.search(
                    r"(\d+)\s*-\s*(\d+)\s*years?",
                    experience_element.get_text(" ", strip=True),
                    re.IGNORECASE,
                )

                if match:
                    experience_min = int(match.group(1))
                    experience_max = int(match.group(2))

            salary_text = (
                salary_element.get_text(" ", strip=True)
                if salary_element
                else None
            )

            jobs.append({
                "organization_name": organization,
                "title": title,
                "description": description,
                "experience_min": experience_min,
                "experience_max": experience_max,
                "salary_text": salary_text,
                "location": "Remote",
                "source_url": source_url,
                "source_name": "turing",
            })

        return jobs

  
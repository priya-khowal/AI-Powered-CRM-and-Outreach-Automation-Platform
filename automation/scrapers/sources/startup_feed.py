
"""Scraper for approved public startup hiring feeds."""

from typing import Any, Dict, List
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from automation.scrapers.base import (
    BaseScraper,
    RateLimitedError,
    AccessDeniedError,
    NetworkTimeoutError,
    SelectorNotFoundError,
)

from automation.scrapers.normalizer import (
    normalize_experience,
    normalize_salary,
    normalize_location,
)


class StartupFeedScraper(BaseScraper):

    def fetch(self, url: str) -> str:
        """Retrieve content from an approved public feed."""

        request = Request(
            url,
            headers={"User-Agent": "StartupFeedScraper/1.0"},
        )

        try:
            with urlopen(request, timeout=15) as response:
                return response.read().decode(
                    "utf-8", errors="replace"
                )

        except HTTPError as exc:
            if exc.code == 429:
                raise RateLimitedError(
                    "Rate limit reached"
                ) from exc

            if exc.code in (401, 403):
                raise AccessDeniedError(
                    "Access denied"
                ) from exc

            raise

        except URLError as exc:
            if isinstance(exc.reason, TimeoutError):
                raise NetworkTimeoutError(
                    "Request timed out"
                ) from exc

            raise

        except TimeoutError as exc:
            raise NetworkTimeoutError(
                "Request timed out"
            ) from exc

    def parse(self, content: str) -> List[Dict[str, Any]]:
        """Extract and normalize startup job listings."""

        soup = BeautifulSoup(content, "html.parser")
        job_cards = soup.select(".job-card")

        if not job_cards:
            raise SelectorNotFoundError(
                "Startup job listings not found"
            )

        results = []

        for card in job_cards:

            def get_text(selector):
                element = card.select_one(selector)
                return element.get_text(strip=True) if element else None

            title = get_text(".job-title")
            company = get_text(".company")
            description = get_text(".description")
            experience = get_text(".experience")
            salary = get_text(".salary")
            location = get_text(".location")

            if not title or not company:
                continue

            exp = normalize_experience(experience)
            salary_data = normalize_salary(salary)

            link = card.select_one("a[href]")

            source_url = (
                urljoin(self.base_url, link["href"])
                if link else self.base_url
            )

            results.append({
                "organization_name": company,
                "title": title,
                "description": description,
                "experience_min": exp[0] if exp else None,
                "experience_max": exp[1] if exp else None,
                "salary_text": (
                    salary_data["normalized"]
                    if salary_data else None
                ),
                "location": normalize_location(location),
                "source_url": source_url,
                "source_name": "startup_feed",
            })

        return results

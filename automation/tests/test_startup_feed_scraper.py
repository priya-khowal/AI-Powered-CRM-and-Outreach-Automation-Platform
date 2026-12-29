
from pathlib import Path

import pytest

from automation.scrapers.sources.startup_feed import StartupFeedScraper
from automation.scrapers.base import SelectorNotFoundError


@pytest.fixture
def scraper():
    return StartupFeedScraper(
        source_id="startups",
        base_url="https://example.com"
    )


@pytest.fixture
def sample_html():
    path = (
        Path(__file__).parent
        / "fixtures"
        / "startup_feed_sample.html"
    )
    return path.read_text(encoding="utf-8")


def test_parse_job_listings(scraper, sample_html):
    results = scraper.parse(sample_html)
    assert len(results) == 2


def test_job_details(scraper, sample_html):
    results = scraper.parse(sample_html)
    job = results[0]

    assert job["title"] == "Python Developer"
    assert job["organization_name"] == "TechNova Startup"
    assert job["experience_min"] == 1
    assert job["experience_max"] == 3
    assert job["source_name"] == "startup_feed"


def test_missing_salary(scraper, sample_html):
    results = scraper.parse(sample_html)
    assert results[1]["salary_text"] is None


def test_source_url(scraper, sample_html):
    results = scraper.parse(sample_html)
    assert results[0]["source_url"] == (
        "https://example.com/jobs/python-developer"
    )


def test_invalid_html(scraper):
    with pytest.raises(SelectorNotFoundError):
        scraper.parse("<html><body></body></html>")

"""Offline tests for the Prosple India scraper (BE-85)."""

from pathlib import Path

from automation.scrapers.registry import _SCRAPER_CLASS_MAP, is_source_approved
from automation.scrapers.sources.prosple import ProspleScraper

FIXTURE = Path(__file__).parent / "fixtures" / "prosple_sample.html"


def test_prosple_is_registered():
    assert is_source_approved("prosple")
    assert _SCRAPER_CLASS_MAP["prosple"] is ProspleScraper


def test_parse_extracts_schema_org_job_posting():
    scraper = ProspleScraper(base_url="https://in.prosple.com")
    records = scraper.parse(FIXTURE.read_text(encoding="utf-8"))

    # The fixture deliberately contains one JSON-LD listing and one
    # HTML-only card; both must be returned even when JSON-LD is present.
    assert len(records) == 2
    record = records[0]
    assert record["organization_name"] == "Example Technologies"
    assert record["title"] == "Graduate Software Engineer"
    assert "reliable software" in record["description"]
    assert record["experience_min"] == 0
    assert record["experience_max"] == 1
    assert "INR" in record["salary_text"]
    assert record["location"] == "Bengaluru, Karnataka, India"
    assert record["source_url"] == "https://in.prosple.com/graduate-jobs/graduate-software-engineer-123"
    assert record["source_name"] == "prosple"

    card_record = records[1]
    assert card_record["title"] == "Product Intern"
    assert card_record["organization_name"] == "Sample Labs"
    assert card_record["location"] == "Remote"
    assert card_record["source_name"] == "prosple"


def test_parse_falls_back_to_html_cards_when_json_ld_missing():
    html = """
    <article class="job-card">
      <h2><a href="/internships/product-intern-456">Product Intern</a></h2>
      <span class="company">Sample Labs</span>
      <span class="location">Remote</span>
      <span class="experience">Fresher</span>
      <p>Work with product managers.</p>
    </article>
    """
    records = ProspleScraper(base_url="https://in.prosple.com").parse(html)
    assert len(records) == 1
    assert records[0]["title"] == "Product Intern"
    assert records[0]["organization_name"] == "Sample Labs"
    assert records[0]["location"] == "Remote"
    assert records[0]["experience_min"] == 0
    assert records[0]["experience_max"] == 0


def test_parse_empty_or_invalid_json_ld_returns_empty():
    scraper = ProspleScraper(base_url="https://in.prosple.com")
    assert scraper.parse("") == []
    assert scraper.parse('<script type="application/ld+json">{broken}</script>') == []


def test_parse_deduplicates_same_job_url():
    html = """
    <script type="application/ld+json">
    {"@type":"JobPosting","title":"Analyst","url":"/jobs/analyst",
     "hiringOrganization":{"name":"Example"}}
    </script>
    <script type="application/ld+json">
    {"@type":"JobPosting","title":"Analyst","url":"/jobs/analyst",
     "hiringOrganization":{"name":"Example"}}
    </script>
    """
    records = ProspleScraper(base_url="https://in.prosple.com").parse(html)
    assert len(records) == 1

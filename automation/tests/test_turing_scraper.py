from pathlib import Path

from automation.scrapers.sources.turing import TuringScraper


def test_turing_scraper_extracts_jobs():
    fixture_path = (
        Path(__file__).parent
        / "fixtures"
        / "turing_sample.html"
    )

    html = fixture_path.read_text(encoding="utf-8")

    scraper = TuringScraper(
        source_id="turing",
        base_url="https://www.turing.com/jobs"
    )

    jobs = scraper.parse(html)

    assert len(jobs) == 2

    first_job = jobs[0]

    assert first_job["organization_name"] == "ABC Technologies"
    assert first_job["title"] == "Python Developer"
    assert "Python developer" in first_job["description"]
    assert first_job["location"] == "Remote"
    assert first_job["experience_min"] == 2
    assert first_job["experience_max"] == 5
    assert first_job["salary_text"] == "$50,000 - $70,000"
    assert first_job["source_name"] == "turing"
    assert first_job["source_url"].endswith("/jobs/python-developer")


def test_turing_scraper_extracts_second_job():
    fixture_path = (
        Path(__file__).parent
        / "fixtures"
        / "turing_sample.html"
    )

    html = fixture_path.read_text(encoding="utf-8")

    scraper = TuringScraper(
        source_id="turing",
        base_url="https://www.turing.com/jobs"
    )

    jobs = scraper.parse(html)

    second_job = jobs[1]

    assert second_job["title"] == "Data Scientist"
    assert second_job["organization_name"] == "XYZ Solutions"
    assert second_job["location"] == "Remote"
    assert second_job["source_name"] == "turing"
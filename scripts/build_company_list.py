#!/usr/bin/env python3
"""
Build a verified company database for India hiring (0-2 years early-career)
across 5 public ATS JSON APIs (Greenhouse, Lever, Ashby, SmartRecruiters, Workday)
and a manual watchlist fallback for non-API portals.
"""

from __future__ import annotations

import json
import re
import ssl
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Target domains
PM = "Product Management"
BA = "Business Analytics & Strategy"
SC = "Supply Chain & Operations"
FIN = "Finance"

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
COMPANIES_OUT = DATA_DIR / "companies.json"
WATCHLIST_OUT = DATA_DIR / "manual_watchlist.json"

TIMEOUT_SECONDS = 9
MAX_WORKERS = 24
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/125.0.0.0 Safari/537.36"
)

SSL_CONTEXT = ssl.create_default_context()


def slugify(name: str) -> str:
    """Return a lowercase alphanumeric slug for fallback ATS probing."""
    return re.sub(r"[^a-z0-9]", "", name.lower())


def now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def http_json(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    extra_headers: dict[str, str] | None = None,
) -> tuple[int, Any]:
    """Perform an HTTP request and return (status_code, parsed_json_or_none)."""
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
    }
    if extra_headers:
        headers.update(extra_headers)

    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers.setdefault("Content-Type", "application/json")

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS, context=SSL_CONTEXT) as resp:
            status = resp.getcode()
            raw = resp.read().decode("utf-8", errors="replace")
            if not raw.strip():
                return status, None
            return status, json.loads(raw)
    except urllib.error.HTTPError as exc:
        return exc.code, None
    except Exception:
        return 0, None


def verify_greenhouse(slug: str) -> dict[str, Any] | None:
    url = f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs"
    status, data = http_json(url)
    if status == 200 and isinstance(data, dict):
        jobs = data.get("jobs")
        if isinstance(jobs, list) and len(jobs) > 0:
            return {"ats": "greenhouse", "slug": slug, "total_jobs_found": len(jobs)}
    return None


def verify_lever(slug: str) -> dict[str, Any] | None:
    url = f"https://api.lever.co/v0/postings/{slug}?mode=json"
    status, data = http_json(url)
    if status == 200 and isinstance(data, list) and len(data) > 0:
        return {"ats": "lever", "slug": slug, "total_jobs_found": len(data)}
    return None


def verify_ashby(slug: str) -> dict[str, Any] | None:
    url = f"https://api.ashbyhq.com/posting-api/job-board/{slug}"
    status, data = http_json(url)
    if status == 200 and isinstance(data, dict):
        jobs = data.get("jobs")
        if isinstance(jobs, list) and len(jobs) > 0:
            return {"ats": "ashby", "slug": slug, "total_jobs_found": len(jobs)}
    return None


def verify_smartrecruiters(slug: str) -> dict[str, Any] | None:
    url = f"https://api.smartrecruiters.com/v1/companies/{slug}/postings"
    status, data = http_json(url)
    if status == 200 and isinstance(data, dict):
        total = data.get("totalFound")
        content = data.get("content")
        count = total if isinstance(total, int) and total > 0 else (len(content) if isinstance(content, list) else 0)
        if count > 0:
            return {"ats": "smartrecruiters", "slug": slug, "total_jobs_found": count}
    return None


def verify_workable(slug: str) -> dict[str, Any] | None:
    url = f"https://apply.workable.com/api/v1/widget/accounts/{slug}"
    status, data = http_json(url)
    if status == 200 and isinstance(data, dict):
        jobs = data.get("jobs")
        if isinstance(jobs, list) and len(jobs) > 0:
            return {"ats": "workable", "slug": slug, "total_jobs_found": len(jobs)}
    return None


def verify_recruitee(slug: str) -> dict[str, Any] | None:
    url = f"https://{slug}.recruitee.com/api/offers/"
    status, data = http_json(url)
    if status == 200 and isinstance(data, dict):
        offers = data.get("offers")
        if isinstance(offers, list) and len(offers) > 0:
            return {"ats": "recruitee", "slug": slug, "total_jobs_found": len(offers)}
    return None


def verify_breezy(slug: str) -> dict[str, Any] | None:
    url = f"https://{slug}.breezy.hr/json"
    status, data = http_json(url)
    if status == 200 and isinstance(data, list) and len(data) > 0:
        return {"ats": "breezy", "slug": slug, "total_jobs_found": len(data)}
    return None


def verify_pinpoint(slug: str) -> dict[str, Any] | None:
    url = f"https://{slug}.pinpointhq.com/postings.json"
    status, data = http_json(url)
    if status == 200 and isinstance(data, dict):
        postings = data.get("data")
        if isinstance(postings, list) and len(postings) > 0:
            return {"ats": "pinpoint", "slug": slug, "total_jobs_found": len(postings)}
    return None


def verify_workday(
    tenants: list[str],
    wds: list[str],
    boards: list[str],
) -> dict[str, Any] | None:
    payload = {
        "appliedFacets": {},
        "limit": 20,
        "offset": 0,
        "searchText": "India",
    }
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    for tenant in tenants:
        for wd in wds:
            for board in boards:
                url = f"https://{tenant}.{wd}.myworkdayjobs.com/wday/cxs/{tenant}/{board}/jobs"
                time.sleep(0.25)
                status, data = http_json(url, method="POST", payload=payload, extra_headers=headers)
                if status == 429:
                    time.sleep(2.5)
                    status, data = http_json(url, method="POST", payload=payload, extra_headers=headers)
                if status == 200 and isinstance(data, dict):
                    total = data.get("total")
                    postings = data.get("jobPostings")
                    india_count = (
                        total
                        if isinstance(total, int) and total > 0
                        else (len(postings) if isinstance(postings, list) else 0)
                    )
                    if india_count > 0:
                        return {
                            "ats": "workday",
                            "tenant": tenant,
                            "wd": wd,
                            "board": board,
                            "india_jobs_found": india_count,
                        }
    return None


def c(
    name: str,
    domains: list[str],
    careers_url: str,
    *,
    gh: list[str] | None = None,
    lever: list[str] | None = None,
    ashby: list[str] | None = None,
    sr: list[str] | None = None,
    workable: list[str] | None = None,
    recruitee: list[str] | None = None,
    wd_tenants: list[str] | None = None,
    wd_wds: list[str] | None = None,
    wd_boards: list[str] | None = None,
    non_api: bool = False,
) -> dict[str, Any]:
    """Helper to construct a seed company entry."""
    return {
        "name": name,
        "domain_focus": domains,
        "careers_url": careers_url,
        "gh": gh or [],
        "lever": lever or [],
        "ashby": ashby or [],
        "sr": sr or [],
        "workable": workable or [],
        "recruitee": recruitee or [],
        "wd_tenants": wd_tenants or [],
        "wd_wds": wd_wds or ["wd1", "wd3", "wd5"],
        "wd_boards": wd_boards or ["External", "Careers", "Global", "India_Careers"],
        "non_api": non_api,
    }


# ---------------------------------------------------------------------------
# 320+ Seeded Companies Hiring in India (0-2 Years Early Career)
# ---------------------------------------------------------------------------
SEED_COMPANIES: list[dict[str, Any]] = [
    # === 1. INDIAN STARTUPS & UNICORNS ===
    c("Razorpay", [PM, BA, FIN], "https://razorpay.com/jobs/", gh=["razorpaysoftwareprivatelimited", "razorpay"], lever=["razorpay"]),
    c("Swiggy", [PM, BA, SC], "https://careers.swiggy.com/", lever=["swiggy"], gh=["swiggy"]),
    c("Zomato", [PM, BA, SC], "https://www.zomato.com/careers", lever=["zomato"], gh=["zomato"]),
    c("Zepto", [PM, BA, SC], "https://www.zeptonow.com/careers", lever=["zepto"], gh=["zepto"], non_api=False),
    c("PhonePe", [PM, BA, FIN], "https://www.phonepe.com/careers/", gh=["phonepe"], lever=["phonepe"]),
    c("CRED", [PM, BA, FIN], "https://careers.cred.club/", lever=["cred"], gh=["cred"]),
    c("Meesho", [PM, BA, SC], "https://www.meesho.io/jobs", lever=["meesho"], gh=["meesho"]),
    c("Flipkart", [PM, BA, SC], "https://www.flipkartcareers.com/", wd_tenants=["flipkart"], wd_wds=["wd1", "wd3", "wd5"], non_api=False),
    c("Groww", [PM, BA, FIN], "https://groww.in/careers", lever=["groww"], gh=["groww"]),
    c("Ather Energy", [PM, SC, BA], "https://www.atherenergy.com/careers", lever=["atherenergy"], gh=["atherenergy"]),
    c("Blinkit", [PM, BA, SC], "https://blinkit.com/careers", lever=["blinkit"], gh=["blinkit"]),
    c("Urban Company", [PM, BA, SC], "https://careers.urbancompany.com/", lever=["urbancompany"], gh=["urbancompany"]),
    c("Nykaa", [PM, BA, SC], "https://www.nykaa.com/careers", lever=["nykaa"], gh=["nykaa"]),
    c("Delhivery", [SC, BA, PM], "https://www.delhivery.com/careers/", lever=["delhivery"], gh=["delhivery"]),
    c("Porter", [SC, BA, PM], "https://porter.in/careers", lever=["porter"], gh=["porter"]),
    c("Shiprocket", [SC, BA, PM], "https://www.shiprocket.in/careers/", lever=["shiprocket"], gh=["shiprocket"]),
    c("Postman", [PM, BA], "https://www.postman.com/company/careers/", gh=["postman"]),
    c("BrowserStack", [PM, BA], "https://www.browserstack.com/careers", gh=["browserstack"], lever=["browserstack"]),
    c("Chargebee", [PM, BA, FIN], "https://www.chargebee.com/careers/", gh=["chargebee"], lever=["chargebee"]),
    c("Freshworks", [PM, BA], "https://www.freshworks.com/company/careers/", sr=["Freshworks", "freshworks"], gh=["freshworks"]),
    c("Lenskart", [PM, BA, SC], "https://hiring.lenskart.com/", lever=["lenskart"], gh=["lenskart"]),
    c("Cars24", [PM, BA, SC], "https://www.cars24.com/careers/", lever=["cars24"], gh=["cars24"]),
    c("Curefit (Cult.fit)", [PM, BA, SC], "https://www.cult.fit/careers", lever=["curefit", "cultfit"]),
    c("PhysicsWallah", [PM, BA], "https://www.pw.live/careers", lever=["physicswallah"], gh=["physicswallah"]),
    c("Paytm", [PM, BA, FIN], "https://paytm.com/careers/", lever=["paytm"], gh=["paytm"]),
    c("Pine Labs", [PM, BA, FIN], "https://www.pinelabs.com/careers", lever=["pinelabs"], gh=["pinelabs"]),
    c("BharatPe", [PM, BA, FIN], "https://bharatpe.com/careers/", lever=["bharatpe"]),
    c("Slice", [PM, BA, FIN], "https://www.sliceit.com/careers", lever=["slice", "sliceit"], gh=["slice"]),
    c("Jupiter", [PM, BA, FIN], "https://jupiter.money/careers/", lever=["jupiter"], gh=["jupiter"]),
    c("Fi Money", [PM, BA, FIN], "https://fi.money/careers", lever=["fimoney", "epifi"], gh=["epifi"]),
    c("Niyo", [PM, BA, FIN], "https://goniyo.com/careers/", lever=["niyo", "goniyo"]),
    c("Acko", [PM, BA, FIN], "https://www.acko.com/careers/", lever=["acko"], gh=["acko"]),
    c("Digit Insurance", [PM, BA, FIN], "https://www.godigit.com/careers", lever=["godigit", "digit"]),
    c("Policybazaar", [PM, BA, FIN], "https://www.policybazaar.com/careers/", lever=["policybazaar"]),
    c("PaisaBazaar", [PM, BA, FIN], "https://www.paisabazaar.com/careers", lever=["paisabazaar"]),
    c("Navi", [PM, BA, FIN], "https://www.navi.com/careers", lever=["navi"], gh=["navi"]),
    c("KreditBee", [PM, BA, FIN], "https://www.kreditbee.in/careers", lever=["kreditbee"]),
    c("Lendingkart", [PM, BA, FIN], "https://www.lendingkart.com/careers/", lever=["lendingkart"]),
    c("OfBusiness", [SC, BA, FIN], "https://www.ofbusiness.com/careers", lever=["ofbusiness"]),
    c("Udaan", [SC, BA, PM], "https://udaan.com/careers", lever=["udaan"]),
    c("Moglix", [SC, BA, PM], "https://www.moglix.com/careers", lever=["moglix"]),
    c("Zetwerk", [SC, BA, PM], "https://www.zetwerk.com/careers/", lever=["zetwerk"]),
    c("Infra.Market", [SC, BA, FIN], "https://infra.market/careers", lever=["inframarket"]),
    c("BlackBuck", [SC, BA, PM], "https://www.blackbuck.com/careers.php", lever=["blackbuck"]),
    c("Shadowfax", [SC, BA, PM], "https://www.shadowfax.in/careers", lever=["shadowfax"]),
    c("Xpressbees", [SC, BA], "https://www.xpressbees.com/careers", lever=["xpressbees"]),
    c("Ecom Express", [SC, BA], "https://ecomexpress.in/careers/", lever=["ecomexpress"]),
    c("ElasticRun", [SC, BA], "https://www.elastic.run/careers/", lever=["elasticrun"]),
    c("Ninjacart", [SC, BA, PM], "https://ninjacart.in/careers/", lever=["ninjacart"]),
    c("BigBasket", [SC, BA, PM], "https://www.bigbasket.com/careers/", lever=["bigbasket"]),
    c("Dunzo", [SC, BA, PM], "https://www.dunzo.com/careers", lever=["dunzo"]),
    c("Rapido", [PM, BA, SC], "https://www.rapido.bike/Careers", lever=["rapido"]),
    c("Ola", [PM, BA, SC], "https://www.olacabs.com/careers", lever=["olacabs", "ola"]),
    c("Ola Electric", [SC, PM, BA], "https://www.olaelectric.com/careers", lever=["olaelectric"]),
    c("BluSmart", [SC, BA, PM], "https://blu-smart.com/careers", lever=["blusmart"]),
    c("Spinny", [PM, BA, SC], "https://www.spinny.com/careers/", lever=["spinny"]),
    c("CarDekho", [PM, BA, FIN], "https://www.cardekho.com/careers", lever=["cardekho"]),
    c("Droom", [PM, BA, SC], "https://droom.in/careers", lever=["droom"]),
    c("NoBroker", [PM, BA, SC], "https://www.nobroker.in/careers", lever=["nobroker"]),
    c("Livspace", [SC, BA, PM], "https://www.livspace.com/in/careers", lever=["livspace"]),
    c("HomeLane", [SC, BA, PM], "https://www.homelane.com/careers", lever=["homelane"]),
    c("Wakefit", [SC, BA, PM], "https://www.wakefit.co/careers", lever=["wakefit"]),
    c("Mamaearth (Honasa)", [PM, BA, SC], "https://honasa.in/careers/", lever=["honasa", "mamaearth"]),
    c("boAt Lifestyle", [SC, BA, PM], "https://www.boat-lifestyle.com/pages/careers", lever=["boatlifestyle", "boat"]),
    c("Sugar Cosmetics", [SC, BA, PM], "https://in.sugarcosmetics.com/pages/careers", lever=["sugarcosmetics"]),
    c("Purplle", [PM, BA, SC], "https://www.purplle.com/careers", lever=["purplle"]),
    c("Myntra", [PM, BA, SC], "https://careers.myntra.com/", gh=["myntra"], lever=["myntra"]),
    c("Ajio", [PM, BA, SC], "https://www.ajio.com/careers", non_api=True),
    c("FirstCry", [SC, BA, PM], "https://www.firstcry.com/careers", lever=["firstcry"]),
    c("1mg (Tata 1mg)", [PM, BA, SC], "https://www.1mg.com/careers", lever=["1mg", "tata1mg"]),
    c("PharmEasy", [SC, BA, PM], "https://pharmeasy.in/careers", lever=["pharmeasy"]),
    c("Pristyn Care", [PM, BA, SC], "https://www.pristyncare.com/careers/", lever=["pristyncare"]),
    c("HealthifyMe", [PM, BA], "https://www.healthifyme.com/careers/", lever=["healthifyme"]),
    c("Dream11", [PM, BA], "https://www.dreamsports.group/careers/", lever=["dreamsports", "dream11"], gh=["dream11"]),
    c("Mobile Premier League (MPL)", [PM, BA], "https://www.mpl.live/careers", lever=["mpl"], gh=["mpl"]),
    c("Games24x7", [PM, BA], "https://www.games24x7.com/careers", lever=["games24x7"]),
    c("ShareChat", [PM, BA], "https://sharechat.com/careers", gh=["sharechat"], lever=["sharechat"]),
    c("Dailyhunt (VerSe)", [PM, BA], "https://www.verse.in/careers", lever=["verse", "dailyhunt"]),
    c("InMobi", [PM, BA], "https://www.inmobi.com/company/careers/", gh=["inmobi"], lever=["inmobi"]),
    c("Glance", [PM, BA], "https://glance.com/careers", gh=["glance"], lever=["glance"]),
    c("Unacademy", [PM, BA], "https://unacademy.com/careers", lever=["unacademy"]),
    c("upGrad", [PM, BA], "https://www.upgrad.com/careers/", lever=["upgrad"]),
    c("Vedantu", [PM, BA], "https://www.vedantu.com/careers", lever=["vedantu"]),
    c("Scaler", [PM, BA], "https://www.scaler.com/careers/", lever=["scaler", "interviewbit"]),
    c("Eruditus", [PM, BA], "https://eruditus.com/careers/", gh=["eruditus"], lever=["eruditus"]),
    c("Gupshup", [PM, BA], "https://www.gupshup.io/careers", gh=["gupshup"], lever=["gupshup"]),
    c("Druva", [PM, BA], "https://www.druva.com/about/careers/", gh=["druva"]),
    c("Icertis", [PM, BA], "https://www.icertis.com/company/careers/", gh=["icertis"], lever=["icertis"]),
    c("Zenoti", [PM, BA], "https://www.zenoti.com/company/careers", gh=["zenoti"]),
    c("Darwinbox", [PM, BA], "https://darwinbox.com/careers", non_api=True),
    c("Whatfix", [PM, BA], "https://whatfix.com/careers/", gh=["whatfix"], lever=["whatfix"]),
    c("CleverTap", [PM, BA], "https://clevertap.com/careers/", gh=["clevertap"], lever=["clevertap"]),
    c("MoEngage", [PM, BA], "https://www.moengage.com/careers/", gh=["moengage"], lever=["moengage"]),
    c("WebEngage", [PM, BA], "https://webengage.com/careers/", lever=["webengage"]),
    c("Amagi", [PM, BA], "https://www.amagi.com/careers", gh=["amagi"], lever=["amagi"]),
    c("Uniphore", [PM, BA], "https://www.uniphore.com/careers/", gh=["uniphore"]),
    c("Yellow.ai", [PM, BA], "https://yellow.ai/careers/", lever=["yellowai"], gh=["yellowai"]),
    c("Haptik", [PM, BA], "https://www.haptik.ai/careers", lever=["haptik"]),
    c("RazorpayX", [PM, BA, FIN], "https://razorpay.com/jobs/", gh=["razorpaysoftwareprivatelimited"]),
    c("Cashfree Payments", [PM, BA, FIN], "https://www.cashfree.com/careers/", lever=["cashfree"], gh=["cashfree"]),
    c("Juspay", [PM, BA, FIN], "https://juspay.in/careers", lever=["juspay"], gh=["juspay"]),
    c("Open Financial", [PM, BA, FIN], "https://open.money/careers", lever=["openfinancial", "bankopen"]),
    c("Setu", [PM, BA, FIN], "https://setu.co/careers", lever=["setu"]),
    c("Perfios", [PM, BA, FIN], "https://www.perfios.com/careers/", lever=["perfios"]),
    c("Smallcase", [PM, BA, FIN], "https://www.smallcase.com/careers/", lever=["smallcase"], gh=["smallcase"]),
    c("INDmoney", [PM, BA, FIN], "https://www.indmoney.com/careers", lever=["indmoney"]),
    c("CoinSwitch", [PM, BA, FIN], "https://coinswitch.co/careers", lever=["coinswitch"]),
    c("CoinDCX", [PM, BA, FIN], "https://careers.coindcx.com/", lever=["coindcx"]),
    c("Zeta", [PM, BA, FIN], "https://www.zeta.tech/careers/", lever=["zeta"], gh=["zeta"]),
    c("Clear (ClearTax)", [PM, BA, FIN], "https://cleartax.in/s/careers", lever=["cleartax"]),
    c("Khatabook", [PM, BA, FIN], "https://khatabook.com/careers", lever=["khatabook"]),
    c("OkCredit", [PM, BA, FIN], "https://okcredit.in/careers", lever=["okcredit"]),
    c("Dukaan", [PM, BA], "https://mydukaan.io/careers", lever=["dukaan"]),
    c("MakeMyTrip", [PM, BA], "https://careers.makemytrip.com/", non_api=True),
    c("Ixigo", [PM, BA], "https://www.ixigo.com/about/careers", lever=["ixigo"]),
    c("EaseMyTrip", [PM, BA], "https://www.easemytrip.com/career.html", non_api=True),
    c("OYO", [PM, BA, SC], "https://www.oyorooms.com/officialoyoblog/careers/", lever=["oyo"]),
    c("Treebo", [PM, BA, SC], "https://www.treebo.com/careers/", lever=["treebo"]),
    c("Zolo", [SC, BA, PM], "https://zolostays.com/careers", lever=["zolo"]),
    c("Stanza Living", [SC, BA, PM], "https://www.stanzaliving.com/careers", lever=["stanzaliving"]),
    c("BookMyShow", [PM, BA], "https://in.bookmyshow.com/careers/", lever=["bookmyshow"]),
    c("Zoho", [PM, BA, FIN], "https://www.zoho.com/careers/", non_api=True),
    c("Zerodha", [PM, BA, FIN], "https://zerodha.com/careers/", non_api=True),
    c("Tally Solutions", [PM, BA, FIN], "https://tallysolutions.com/careers/", non_api=True),
    c("Info Edge (Naukri)", [PM, BA], "https://www.infoedge.in/careers", non_api=True),
    c("IndiaMART", [PM, BA, SC], "https://careers.indiamart.com/", non_api=True),
    c("Justdial", [PM, BA], "https://www.justdial.com/careers", non_api=True),
    c("Nykaa Fashion", [PM, BA, SC], "https://www.nykaafashion.com/careers", non_api=True),
    c("CARS24 Financial Services", [FIN, BA], "https://www.cars24.com/careers/", non_api=True),
    c("Licious", [SC, BA, PM], "https://www.licious.in/careers", lever=["licious"]),
    c("Country Delight", [SC, BA, PM], "https://countrydelight.in/careers", lever=["countrydelight"]),
    c("Rebel Foods", [SC, BA, PM], "https://www.rebelfoods.com/careers", lever=["rebelfoods"]),
    c("EatClub (Box8)", [SC, BA, PM], "https://eatclub.in/careers", lever=["box8", "eatclub"]),

    # === 2. GLOBAL TECH & SAAS GCCs IN INDIA ===
    c("Atlassian", [PM, BA], "https://www.atlassian.com/company/careers", lever=["atlassian"], gh=["atlassian"]),
    c("Stripe", [PM, BA, FIN], "https://stripe.com/jobs", gh=["stripe"]),
    c("Uber", [PM, BA, SC], "https://www.uber.com/us/en/careers/", wd_tenants=["uber"], non_api=False),
    c("Airbnb", [PM, BA], "https://careers.airbnb.com/", gh=["airbnb"]),
    c("Rippling", [PM, BA, FIN], "https://www.rippling.com/careers", ashby=["rippling"], gh=["rippling"]),
    c("Deel", [PM, BA, FIN], "https://www.deel.com/careers/", ashby=["deel"]),
    c("Coinbase", [PM, BA, FIN], "https://www.coinbase.com/careers", gh=["coinbase"]),
    c("Adobe", [PM, BA, FIN], "https://www.adobe.com/careers.html", wd_tenants=["adobe"], wd_wds=["wd5"], wd_boards=["external_experienced", "External"]),
    c("Cisco", [PM, BA, SC], "https://jobs.cisco.com/", wd_tenants=["cisco"], non_api=False),
    c("Salesforce", [PM, BA, FIN], "https://careers.salesforce.com/", wd_tenants=["salesforce"], wd_wds=["wd12", "wd1"], wd_boards=["External_Career_Site", "External"]),
    c("ServiceNow", [PM, BA], "https://careers.servicenow.com/", sr=["ServiceNow"]),
    c("Intuit", [PM, BA, FIN], "https://www.intuit.com/careers/", wd_tenants=["intuit"], wd_wds=["wd1"], wd_boards=["External"]),
    c("PayPal", [PM, BA, FIN], "https://careers.pypl.com/", wd_tenants=["paypal"], wd_wds=["wd1"], wd_boards=["jobs"]),
    c("Expedia Group", [PM, BA], "https://careers.expediagroup.com/", wd_tenants=["expedia"], wd_wds=["wd5"], wd_boards=["search"]),
    c("Walmart Global Tech", [PM, BA, SC], "https://careers.walmart.com/", wd_tenants=["walmart"], wd_wds=["wd5"], wd_boards=["WalmartExternal"]),
    c("Target India", [PM, BA, SC], "https://corporate.target.com/careers", wd_tenants=["target"], wd_wds=["wd5"], wd_boards=["targetcareers"]),
    c("Lowe's India", [PM, BA, SC], "https://talent.lowes.com/", wd_tenants=["lowes"], wd_wds=["wd5"], wd_boards=["LWS_External_Careers", "External"]),
    c("Databricks", [PM, BA], "https://www.databricks.com/company/careers", gh=["databricks"]),
    c("Snowflake", [PM, BA], "https://careers.snowflake.com/", ashby=["snowflake"], gh=["snowflake"]),
    c("Confluent", [PM, BA], "https://www.confluent.io/careers/", ashby=["confluent"], gh=["confluent"]),
    c("Cloudflare", [PM, BA], "https://www.cloudflare.com/careers/", gh=["cloudflare"]),
    c("MongoDB", [PM, BA], "https://www.mongodb.com/careers", gh=["mongodb"]),
    c("Elastic", [PM, BA], "https://www.elastic.co/about/careers/", gh=["elastic"]),
    c("Datadog", [PM, BA], "https://careers.datadoghq.com/", gh=["datadog"]),
    c("Figma", [PM, BA], "https://www.figma.com/careers/", gh=["figma"]),
    c("Notion", [PM, BA], "https://www.notion.so/careers", ashby=["notion"], gh=["notion"]),
    c("Linear", [PM, BA], "https://linear.app/careers", ashby=["linear"]),
    c("Vercel", [PM, BA], "https://vercel.com/careers", gh=["vercel"], ashby=["vercel"]),
    c("Supabase", [PM, BA], "https://supabase.com/careers", ashby=["supabase"]),
    c("Airtable", [PM, BA], "https://airtable.com/careers", gh=["airtable"]),
    c("Asana", [PM, BA], "https://asana.com/jobs", gh=["asana"]),
    c("GitLab", [PM, BA], "https://about.gitlab.com/jobs/", gh=["gitlab"]),
    c("GitHub", [PM, BA], "https://github.com/about/careers", gh=["github"]),
    c("Twilio", [PM, BA], "https://www.twilio.com/en-us/company/jobs", gh=["twilio"]),
    c("Okta", [PM, BA], "https://www.okta.com/company/careers/", gh=["okta"]),
    c("CrowdStrike", [PM, BA], "https://www.crowdstrike.com/careers/", wd_tenants=["crowdstrike"], wd_wds=["wd5"], wd_boards=["crowdstrikecareers"]),
    c("Zscaler", [PM, BA], "https://www.zscaler.com/careers", sr=["Zscaler"], gh=["zscaler"]),
    c("Palo Alto Networks", [PM, BA], "https://jobs.paloaltonetworks.com/", sr=["PaloAltoNetworks2", "PaloAltoNetworks"]),
    c("Rubrik", [PM, BA], "https://www.rubrik.com/company/careers", gh=["rubrik"]),
    c("Cohesity", [PM, BA], "https://www.cohesity.com/company/careers/", gh=["cohesity"]),
    c("Nutanix", [PM, BA], "https://www.nutanix.com/company/careers", gh=["nutanix"]),
    c("Vmware (Broadcom)", [PM, BA], "https://careers.broadcom.com/", wd_tenants=["broadcom"], wd_wds=["wd1"], wd_boards=["External_Career"]),
    c("Workday", [PM, BA, FIN], "https://www.workday.com/en-us/company/careers.html", wd_tenants=["workday"], wd_wds=["wd5"], wd_boards=["Workday"]),
    c("Autodesk", [PM, BA], "https://www.autodesk.com/careers", wd_tenants=["autodesk"], wd_wds=["wd1"], wd_boards=["Ext"]),
    c("Splunk", [PM, BA], "https://www.splunk.com/en_us/careers.html", gh=["splunk"]),
    c("HubSpot", [PM, BA], "https://www.hubspot.com/careers", gh=["hubspot"]),
    c("Zendesk", [PM, BA], "https://jobs.zendesk.com/", wd_tenants=["zendesk"], wd_wds=["wd1"], wd_boards=["zendesk"]),
    c("DocuSign", [PM, BA], "https://www.docusign.com/company/careers", gh=["docusign"]),
    c("Dropbox", [PM, BA], "https://jobs.dropbox.com/", gh=["dropbox"]),
    c("Box", [PM, BA], "https://careers.box.com/", gh=["boxinc", "box"]),
    c("Zoom", [PM, BA], "https://careers.zoom.us/", wd_tenants=["zoom"], wd_wds=["wd5"], wd_boards=["Zoom"]),
    c("Spotify", [PM, BA], "https://www.lifeatspotify.com/", lever=["spotify"]),
    c("Netflix", [PM, BA], "https://jobs.netflix.com/", lever=["netflix"]),
    c("Pinterest", [PM, BA], "https://www.pinterestcareers.com/", gh=["pinterest"]),
    c("Reddit", [PM, BA], "https://www.redditinc.com/careers", gh=["reddit"]),
    c("Discord", [PM, BA], "https://discord.com/careers", gh=["discord"]),
    c("Duolingo", [PM, BA], "https://careers.duolingo.com/", gh=["duolingo"]),
    c("Canva", [PM, BA], "https://www.lifeatcanva.com/", sr=["Canva"]),
    c("Grammarly", [PM, BA], "https://www.grammarly.com/jobs", gh=["grammarly"]),
    c("Coursera", [PM, BA], "https://about.coursera.org/careers/", gh=["coursera"]),
    c("Udemy", [PM, BA], "https://about.udemy.com/careers/", gh=["udemy"]),
    c("Toast", [PM, BA], "https://careers.toasttab.com/", gh=["toast"]),
    c("Square (Block)", [PM, BA, FIN], "https://block.xyz/careers", sr=["Square", "Block"]),
    c("Affirm", [PM, BA, FIN], "https://www.affirm.com/careers", gh=["affirm"]),
    c("Brex", [PM, BA, FIN], "https://www.brex.com/careers", gh=["brex"]),
    c("Plaid", [PM, BA, FIN], "https://plaid.com/careers/", lever=["plaid"], gh=["plaid"]),
    c("Chime", [PM, BA, FIN], "https://www.chime.com/careers/", gh=["chime"]),
    c("Robinhood", [PM, BA, FIN], "https://careers.robinhood.com/", gh=["robinhood"]),
    c("Wise", [PM, BA, FIN], "https://wise.jobs/", sr=["Wise", "TransferWise"]),
    c("Revolut", [PM, BA, FIN], "https://www.revolut.com/careers/", gh=["revolut"]),
    c("Adyen", [PM, BA, FIN], "https://careers.adyen.com/", gh=["adyen"]),
    c("Checkout.com", [PM, BA, FIN], "https://www.checkout.com/careers", gh=["checkoutcom"]),
    c("DoorDash", [PM, BA, SC], "https://careers.doordash.com/", gh=["doordash"]),
    c("Instacart", [PM, BA, SC], "https://instacart.careers/", gh=["instacart"]),
    c("Lyft", [PM, BA], "https://www.lyft.com/careers", gh=["lyft"]),
    c("Booking.com", [PM, BA], "https://jobs.booking.com/", gh=["bookingcom"]),
    c("Agoda", [PM, BA], "https://careersatagoda.com/", gh=["agoda"]),
    c("TripAdvisor", [PM, BA], "https://careers.tripadvisor.com/", gh=["tripadvisor"]),
    c("Grab", [PM, BA, SC], "https://grab.careers/", sr=["Grab"]),
    c("Gojek (GoTo)", [PM, BA, SC], "https://www.gotocompany.com/careers", gh=["gojek"], lever=["gojek"]),
    c("Shopee", [PM, BA, SC], "https://careers.shopee.in/", non_api=True),
    c("LinkedIn", [PM, BA], "https://careers.linkedin.com/", sr=["LinkedIn"]),
    c("Twitter / X", [PM, BA], "https://careers.x.com/", non_api=True),
    c("NVIDIA", [PM, BA], "https://www.nvidia.com/en-us/about-nvidia/careers/", wd_tenants=["nvidia"], wd_wds=["wd5"], wd_boards=["NVIDIAExternalCareerSite"]),
    c("Qualcomm", [PM, BA, SC], "https://careers.qualcomm.com/", wd_tenants=["qualcomm"], wd_wds=["wd5"], wd_boards=["External"]),
    c("Intel", [PM, BA, SC], "https://jobs.intel.com/", wd_tenants=["intel"], wd_wds=["wd1"], wd_boards=["External"]),
    c("AMD", [PM, BA, SC], "https://careers.amd.com/", non_api=True),
    c("Texas Instruments", [SC, BA, FIN], "https://careers.ti.com/", non_api=True),
    c("Micron Technology", [SC, BA, FIN], "https://careers.micron.com/", wd_tenants=["micron"], wd_wds=["wd1"], wd_boards=["External"]),
    c("Applied Materials", [SC, BA], "https://careers.appliedmaterials.com/", wd_tenants=["appliedmaterials"], wd_wds=["wd5"], wd_boards=["External"]),
    c("HP Inc.", [SC, BA, FIN], "https://jobs.hp.com/", wd_tenants=["hp"], wd_wds=["wd5"], wd_boards=["ExternalCareerSite"]),
    c("Hewlett Packard Enterprise", [PM, BA, SC], "https://careers.hpe.com/", wd_tenants=["hpe"], wd_wds=["wd5"], wd_boards=["JobsatHPE"]),
    c("Dell Technologies", [PM, BA, SC, FIN], "https://jobs.dell.com/", wd_tenants=["dell"], wd_wds=["wd1"], wd_boards=["External"]),
    c("Lenovo", [SC, BA, PM], "https://jobs.lenovo.com/", non_api=True),
    c("NetApp", [PM, BA], "https://careers.netapp.com/", non_api=True),
    c("Juniper Networks", [PM, BA], "https://careers.juniper.net/", non_api=True),
    c("Arista Networks", [PM, BA], "https://www.arista.com/en/careers", sr=["AristaNetworks"]),
    c("Synopsys", [PM, BA], "https://www.synopsys.com/careers.html", non_api=True),
    c("Cadence Design Systems", [PM, BA], "https://www.cadence.com/en_US/home/company/careers.html", wd_tenants=["cadence"], wd_wds=["wd1"], wd_boards=["External_Careers"]),
    c("SAP", [PM, BA, FIN], "https://jobs.sap.com/", non_api=True),
    c("Oracle", [PM, BA, FIN], "https://www.oracle.com/careers/", non_api=True),
    c("IBM", [PM, BA, SC, FIN], "https://www.ibm.com/careers", non_api=True),
    c("Microsoft", [PM, BA, FIN], "https://careers.microsoft.com/", non_api=True),
    c("Google", [PM, BA, FIN], "https://www.google.com/about/careers/applications/", non_api=True),
    c("Amazon", [PM, BA, SC, FIN], "https://www.amazon.jobs/", non_api=True),
    c("Meta", [PM, BA], "https://www.metacareers.com/", non_api=True),
    c("Apple", [PM, BA, SC, FIN], "https://jobs.apple.com/", non_api=True),
    c("Tesco Bengaluru", [PM, BA, SC], "https://www.tesco.com/careers/in/", non_api=True),
    c("Sainsbury's Tech India", [PM, BA], "https://sainsburys.jobs/", non_api=True),
    c("Macy's Tech", [PM, BA, SC], "https://www.macysjobs.com/", non_api=True),
    c("Gap Inc. India", [PM, BA, SC], "https://www.gapinc.com/en-us/careers", sr=["GapInc"]),
    c("Nike India", [SC, BA, PM], "https://jobs.nike.com/", wd_tenants=["nike"], wd_wds=["wd1"], wd_boards=["NKE"]),
    c("Adidas India", [SC, BA, PM], "https://careers.adidas-group.com/", non_api=True),
    c("Puma India", [SC, BA, PM], "https://about.puma.com/en/careers", wd_tenants=["puma"], wd_wds=["wd3"], wd_boards=["PUMA_Careers"]),
    c("Decathlon India", [SC, BA], "https://recruitment.decathlon.in/", sr=["Decathlon"]),
    c("IKEA India", [SC, BA], "https://www.ikea.com/in/en/this-is-ikea/work-with-us/", sr=["IKEA"]),
    c("H&M India", [SC, BA], "https://career.hm.com/", sr=["HMGroup"]),

    # === 3. FMCG, SUPPLY CHAIN, LOGISTICS & INDUSTRIAL MNCs ===
    c("Procter & Gamble (P&G)", [SC, BA, FIN, PM], "https://www.pgcareers.com/", wd_tenants=["pg"], wd_wds=["wd5"], wd_boards=["1000"]),
    c("Unilever (HUL)", [SC, BA, FIN, PM], "https://careers.unilever.com/", wd_tenants=["unilever"], wd_wds=["wd3"], wd_boards=["Unilever_Experienced_Professionals", "External"]),
    c("Nestlé India", [SC, BA, FIN], "https://www.nestle.in/jobs", non_api=True),
    c("ITC Limited", [SC, BA, FIN], "https://www.itcportal.com/careers/", non_api=True),
    c("Mondelez International", [SC, BA, FIN], "https://www.mondelezinternational.com/careers/", wd_tenants=["mdlz"], wd_wds=["wd3"], wd_boards=["External"]),
    c("Reckitt", [SC, BA, FIN], "https://careers.reckitt.com/", non_api=True),
    c("Colgate-Palmolive", [SC, BA, FIN], "https://jobs.colgate.com/", non_api=True),
    c("PepsiCo India", [SC, BA, FIN], "https://www.pepsicojobs.com/", non_api=True),
    c("Coca-Cola India", [SC, BA, FIN], "https://www.coca-colacompany.com/careers", wd_tenants=["coke"], wd_wds=["wd1"], wd_boards=["coca-cola-careers"]),
    c("Diageo India", [SC, BA, FIN], "https://www.diageo.com/en/careers", wd_tenants=["diageo"], wd_wds=["wd3"], wd_boards=["Diageo_Careers"]),
    c("AB InBev India", [SC, BA, FIN], "https://www.ab-inbev.com/careers/", wd_tenants=["abinbev"], wd_wds=["wd1"], wd_boards=["ABI"]),
    c("Heineken (UBL)", [SC, BA, FIN], "https://careers.theheinekencompany.com/", non_api=True),
    c("Danone India", [SC, BA, FIN], "https://careers.danone.com/", non_api=True),
    c("Kraft Heinz", [SC, BA, FIN], "https://careers.kraftheinz.com/", wd_tenants=["kraftheinz"], wd_wds=["wd1"], wd_boards=["External"]),
    c("General Mills India", [SC, BA, FIN], "https://careers.generalmills.com/", wd_tenants=["generalmills"], wd_wds=["wd5"], wd_boards=["External"]),
    c("Kellanova (Kellogg's)", [SC, BA, FIN], "https://jobs.kellanova.com/", non_api=True),
    c("Mars India", [SC, BA, FIN], "https://careers.mars.com/", wd_tenants=["mars"], wd_wds=["wd5"], wd_boards=["External"]),
    c("L'Oréal India", [SC, BA, FIN, PM], "https://careers.loreal.com/", non_api=True),
    c("Estée Lauder", [SC, BA, FIN], "https://www.elcompanies.com/en/careers", non_api=True),
    c("Kimberly-Clark", [SC, BA, FIN], "https://www.careersatkc.com/", wd_tenants=["kimberlyclark"], wd_wds=["wd1"], wd_boards=["External"]),
    c("Johnson & Johnson", [SC, BA, FIN], "https://www.careers.jnj.com/", wd_tenants=["jj"], wd_wds=["wd5"], wd_boards=["JJ"]),
    c("A.P. Moller - Maersk", [SC, BA, FIN], "https://www.maersk.com/careers", wd_tenants=["maersk"], wd_wds=["wd3"], wd_boards=["Maersk_Careers"]),
    c("DHL Group", [SC, BA], "https://careers.dhl.com/", wd_tenants=["dhl"], wd_wds=["wd3"], wd_boards=["dpdhl"]),
    c("FedEx", [SC, BA], "https://careers.fedex.com/", wd_tenants=["fedex"], wd_wds=["wd1"], wd_boards=["External"]),
    c("UPS", [SC, BA], "https://www.jobs-ups.com/", non_api=True),
    c("Kuehne+Nagel", [SC, BA], "https://jobs.kuehne-nagel.com/", non_api=True),
    c("DB Schenker", [SC, BA], "https://www.dbschenker.com/global/about/careers", non_api=True),
    c("DSV", [SC, BA], "https://www.dsv.com/en/careers", non_api=True),
    c("C.H. Robinson", [SC, BA], "https://jobs.chrobinson.com/", wd_tenants=["chrobinson"], wd_wds=["wd5"], wd_boards=["External"]),
    c("Schneider Electric", [SC, BA, PM], "https://www.se.com/in/en/about-us/careers/overview.jsp", wd_tenants=["schneiderelectric"], wd_wds=["wd3"], wd_boards=["External"]),
    c("Siemens", [SC, BA, FIN, PM], "https://jobs.siemens.com/", non_api=True),
    c("ABB", [SC, BA, FIN], "https://careers.abb/", wd_tenants=["abb"], wd_wds=["wd3"], wd_boards=["External_Career_Page"]),
    c("Honeywell", [SC, BA, PM], "https://careers.honeywell.com/", non_api=True),
    c("Bosch India", [SC, BA, PM], "https://www.bosch.in/careers/", sr=["BoschGroup"]),
    c("Continental India", [SC, BA], "https://www.continental.com/en/career/", sr=["Continental"]),
    c("ZF Group", [SC, BA], "https://jobs.zf.com/", non_api=True),
    c("Cummins India", [SC, BA, FIN], "https://www.cummins.com/careers", non_api=True),
    c("Caterpillar", [SC, BA, FIN], "https://careers.caterpillar.com/", wd_tenants=["cat"], wd_wds=["wd5"], wd_boards=["CaterpillarCareers"]),
    c("John Deere", [SC, BA, PM], "https://careers.deere.com/", non_api=True),
    c("GE Aerospace / Vernova", [SC, BA, FIN], "https://jobs.gecareers.com/", wd_tenants=["ge"], wd_wds=["wd5"], wd_boards=["GE_External"]),
    c("Philips India", [SC, BA, PM], "https://www.careers.philips.com/", wd_tenants=["philips"], wd_wds=["wd3"], wd_boards=["jobs-and-careers"]),
    c("3M India", [SC, BA, FIN], "https://www.3m.com/3M/en_US/careers-us/", wd_tenants=["3m"], wd_wds=["wd1"], wd_boards=["Search"]),
    c("Eaton", [SC, BA, FIN], "https://jobs.eaton.com/", non_api=True),
    c("Emerson", [SC, BA, FIN], "https://www.emerson.com/en-us/careers", non_api=True),
    c("Rockwell Automation", [SC, BA], "https://www.rockwellautomation.com/en-us/company/careers.html", wd_tenants=["rockwellautomation"], wd_wds=["wd1"], wd_boards=["External_Rockwell_Automation"]),
    c("Saint-Gobain India", [SC, BA, FIN], "https://www.saint-gobain.co.in/careers", sr=["SaintGobain"]),
    c("LafargeHolcim (Ambuja)", [SC, BA], "https://www.ambujacement.com/careers", non_api=True),
    c("Dabur India", [SC, BA, FIN], "https://www.dabur.com/careers", non_api=True),
    c("Marico", [SC, BA, FIN], "https://marico.com/india/careers", non_api=True),
    c("Godrej Consumer Products", [SC, BA, FIN], "https://www.godrejcareers.com/", non_api=True),
    c("Britannia Industries", [SC, BA, FIN], "https://www.britannia.co.in/careers", non_api=True),
    c("Asian Paints", [SC, BA, FIN], "https://www.asianpaints.com/more/careers.html", non_api=True),
    c("Pidilite Industries", [SC, BA, FIN], "https://www.pidilite.com/careers/", non_api=True),
    c("Tata Consumer Products", [SC, BA, FIN], "https://www.tataconsumer.com/careers", non_api=True),
    c("Tata Motors", [SC, BA, FIN], "https://www.tatamotors.com/careers/", non_api=True),
    c("Tata Steel", [SC, BA, FIN], "https://www.tatasteel.com/careers/", non_api=True),
    c("Mahindra & Mahindra", [SC, BA, FIN], "https://www.mahindra.com/careers", non_api=True),
    c("Bajaj Auto", [SC, BA, FIN], "https://www.bajajauto.com/careers", non_api=True),
    c("Hero MotoCorp", [SC, BA, FIN], "https://www.heromotocorp.com/en-in/careers.html", non_api=True),
    c("TVS Motor Company", [SC, BA, FIN], "https://www.tvsmotor.com/careers", non_api=True),
    c("Maruti Suzuki", [SC, BA, FIN], "https://www.marutisuzuki.com/corporate/careers", non_api=True),
    c("Hyundai Motor India", [SC, BA, FIN], "https://www.hyundai.com/in/en/hyundai-story/career", non_api=True),
    c("Larsen & Toubro (L&T)", [SC, BA, FIN], "https://www.larsentoubro.com/corporate/careers/", non_api=True),
    c("Reliance Industries", [SC, BA, FIN, PM], "https://careers.ril.com/", non_api=True),
    c("Adani Group", [SC, BA, FIN], "https://www.adani.com/careers", non_api=True),
    c("JSW Group", [SC, BA, FIN], "https://www.jsw.in/careers", non_api=True),
    c("Vedanta", [SC, BA, FIN], "https://www.vedantalimited.com/eng/careers.php", non_api=True),

    # === 4. CONSULTING, ANALYTICS & PROFESSIONAL SERVICES ===
    c("Accenture", [BA, PM, SC, FIN], "https://www.accenture.com/in-en/careers", wd_tenants=["accenture"], wd_wds=["wd3"], wd_boards=["AccentureCareers"]),
    c("Deloitte", [BA, FIN, SC, PM], "https://www2.deloitte.com/ui/en/pages/careers/articles/life-at-deloitte-india.html", non_api=True),
    c("PwC India", [BA, FIN, SC], "https://www.pwc.in/careers.html", wd_tenants=["pwc"], wd_wds=["wd3"], wd_boards=["Global_Experienced_Careers", "Global_Campus_Careers"]),
    c("EY (Ernst & Young)", [BA, FIN, SC], "https://www.ey.com/en_in/careers", non_api=True),
    c("KPMG India", [BA, FIN, SC], "https://kpmg.com/in/en/home/careers.html", non_api=True),
    c("McKinsey & Company", [BA, FIN, SC, PM], "https://www.mckinsey.com/careers", non_api=True),
    c("Boston Consulting Group (BCG)", [BA, FIN, SC, PM], "https://careers.bcg.com/", non_api=True),
    c("Bain & Company", [BA, FIN, SC, PM], "https://www.bain.com/careers/", non_api=True),
    c("Kearney", [SC, BA, FIN], "https://www.kearney.com/careers", non_api=True),
    c("Oliver Wyman", [BA, FIN], "https://www.oliverwyman.com/careers.html", wd_tenants=["mmc"], wd_wds=["wd1"], wd_boards=["oliverwyman"]),
    c("Roland Berger", [BA, SC], "https://www.rolandberger.com/en/Join/", sr=["RolandBerger"]),
    c("Arthur D. Little", [BA, SC], "https://www.adlittle.com/en/careers", non_api=True),
    c("ZS Associates", [BA, PM, SC], "https://www.zs.com/careers", gh=["zsassociates"], wd_tenants=["zsassociates"]),
    c("Fractal Analytics", [BA, PM], "https://fractal.ai/careers/", sr=["FractalAnalytics"], lever=["fractal"]),
    c("Mu Sigma", [BA], "https://www.mu-sigma.com/careers", non_api=True),
    c("Tiger Analytics", [BA, PM], "https://www.tigeranalytics.com/careers/", sr=["TigerAnalytics"], lever=["tigeranalytics"]),
    c("LatentView Analytics", [BA], "https://www.latentview.com/careers/", non_api=True),
    c("Tredence", [BA], "https://www.tredence.com/careers", sr=["Tredence"]),
    c("EXL Service", [BA, FIN], "https://www.exlservice.com/careers", sr=["EXLService"]),
    c("Genpact", [BA, FIN, SC], "https://www.genpact.com/careers", non_api=True),
    c("WNS Global Services", [BA, FIN, SC], "https://www.wns.com/careers", sr=["WNSGlobalServices"]),
    c("Capgemini", [BA, PM, SC], "https://www.capgemini.com/in-en/careers/", non_api=True),
    c("Cognizant", [BA, PM, FIN], "https://careers.cognizant.com/", non_api=True),
    c("Tata Consultancy Services (TCS)", [BA, PM, SC, FIN], "https://www.tcs.com/careers", non_api=True),
    c("Infosys", [BA, PM, SC, FIN], "https://www.infosys.com/careers/", non_api=True),
    c("Wipro", [BA, PM, SC, FIN], "https://careers.wipro.com/", non_api=True),
    c("HCLTech", [BA, PM, SC], "https://www.hcltech.com/careers", non_api=True),
    c("Tech Mahindra", [BA, PM], "https://careers.techmahindra.com/", non_api=True),
    c("LTIMindtree", [BA, PM], "https://www.ltimindtree.com/careers/", non_api=True),
    c("Publicis Sapient", [PM, BA], "https://careers.publicissapient.com/", sr=["PublicisSapient"]),
    c("Thoughtworks", [PM, BA], "https://www.thoughtworks.com/careers", gh=["thoughtworks"]),
    c("EPAM Systems", [PM, BA], "https://www.epam.com/careers", non_api=True),
    c("Globant", [PM, BA], "https://career.globant.com/", non_api=True),
    c("Gartner", [BA, PM], "https://jobs.gartner.com/", wd_tenants=["gartner"], wd_wds=["wd5"], wd_boards=["EXT"]),
    c("Forrester", [BA], "https://www.forrester.com/careers/", gh=["forrester"]),
    c("Nielsen", [BA], "https://www.nielsen.com/careers/", sr=["Nielsen"]),
    c("NielsenIQ", [BA], "https://nielseniq.com/global/en/careers/", sr=["NielsenIQ"]),
    c("Kantar", [BA], "https://www.kantar.com/careers", wd_tenants=["kantar"], wd_wds=["wd3"], wd_boards=["Kantar"]),
    c("Ipsos", [BA], "https://www.ipsos.com/en/careers", non_api=True),
    c("Dun & Bradstreet", [BA, FIN], "https://www.dnb.com/careers.html", wd_tenants=["dnb"], wd_wds=["wd1"], wd_boards=["External"]),
    c("S&P Global", [FIN, BA], "https://careers.spglobal.com/", wd_tenants=["spgi"], wd_wds=["wd5"], wd_boards=["SPGI_Careers"]),
    c("Moody's", [FIN, BA], "https://careers.moodys.com/", wd_tenants=["moodys"], wd_wds=["wd1"], wd_boards=["Moodys"]),
    c("Fitch Group", [FIN, BA], "https://careers.fitch.group/", wd_tenants=["fitch"], wd_wds=["wd1"], wd_boards=["External"]),
    c("CRISIL", [FIN, BA], "https://www.crisil.com/en/home/careers.html", non_api=True),
    c("ICRA", [FIN, BA], "https://www.icra.in/Career/Index", non_api=True),
    c("MSCI", [FIN, BA], "https://careers.msci.com/", sr=["MSCI"]),
    c("Morningstar", [FIN, BA], "https://www.morningstar.com/careers", wd_tenants=["morningstar"], wd_wds=["wd5"], wd_boards=["Americas", "Asia", "Global"]),
    c("FactSet", [FIN, BA], "https://www.factset.com/careers", wd_tenants=["factset"], wd_wds=["wd1"], wd_boards=["External"]),
    c("Bloomberg", [FIN, BA, PM], "https://www.bloomberg.com/company/careers/", non_api=True),
    c("LSEG (Refinitiv)", [FIN, BA], "https://www.lseg.com/en/careers", wd_tenants=["lseg"], wd_wds=["wd3"], wd_boards=["Careers"]),

    # === 5. FINANCE, BANKING, FINTECH & INVESTMENT MANAGEMENT ===
    c("Mastercard", [PM, BA, FIN], "https://careers.mastercard.com/", wd_tenants=["mastercard"], wd_wds=["wd1"], wd_boards=["CorporateCareers"]),
    c("Visa", [PM, BA, FIN], "https://usa.visa.com/careers.html", sr=["Visa"]),
    c("American Express", [BA, FIN, PM], "https://www.americanexpress.com/en-us/careers/", wd_tenants=["aexp"], wd_wds=["wd1"], wd_boards=["Amex_Careers", "External"]),
    c("Citi", [FIN, BA], "https://jobs.citi.com/", wd_tenants=["citi"], wd_wds=["wd5"], wd_boards=["2"]),
    c("JPMorgan Chase", [FIN, BA, PM], "https://careers.jpmorgan.com/", non_api=True),
    c("BlackRock", [FIN, BA], "https://careers.blackrock.com/", wd_tenants=["blackrock"], wd_wds=["wd1"], wd_boards=["BlackRock_Professional"]),
    c("Fidelity Investments", [FIN, BA, PM], "https://jobs.fidelity.com/", wd_tenants=["fidelityinvestments"], wd_wds=["wd1"], wd_boards=["FidelityCareers"]),
    c("Fidelity International", [FIN, BA], "https://careers.fidelityinternational.com/", wd_tenants=["fil"], wd_wds=["wd3"], wd_boards=["Fidelity_International"]),
    c("HSBC", [FIN, BA], "https://www.hsbc.com/careers", non_api=True),
    c("Barclays", [FIN, BA], "https://search.jobs.barclays/", non_api=True),
    c("Wells Fargo", [FIN, BA], "https://www.wellsfargojobs.com/", wd_tenants=["wf"], wd_wds=["wd1"], wd_boards=["WellsFargoJobs"]),
    c("Morgan Stanley", [FIN, BA], "https://www.morganstanley.com/people-opportunities/students-graduates", non_api=True),
    c("Goldman Sachs", [FIN, BA], "https://www.goldmansachs.com/careers/", non_api=True),
    c("Bank of America", [FIN, BA], "https://careers.bankofamerica.com/", wd_tenants=["bankofamerica"], wd_wds=["wd1"], wd_boards=["Careers"]),
    c("Deutsche Bank", [FIN, BA], "https://careers.db.com/", wd_tenants=["db"], wd_wds=["wd3"], wd_boards=["DBWebsite"]),
    c("UBS", [FIN, BA], "https://www.ubs.com/global/en/careers.html", non_api=True),
    c("Standard Chartered", [FIN, BA], "https://www.sc.com/en/careers/", non_api=True),
    c("BNP Paribas", [FIN, BA], "https://group.bnpparibas/en/careers", non_api=True),
    c("Societe Generale", [FIN, BA], "https://careers.societegenerale.com/", non_api=True),
    c("Nomura", [FIN, BA], "https://www.nomura.com/careers/", non_api=True),
    c("Macquarie Group", [FIN, BA], "https://www.macquarie.com/au/en/careers.html", non_api=True),
    c("State Street", [FIN, BA], "https://careers.statestreet.com/", wd_tenants=["statestreet"], wd_wds=["wd1"], wd_boards=["Global"]),
    c("BNY", [FIN, BA], "https://www.bny.com/corporate/global/en/careers.html", non_api=True),
    c("Northern Trust", [FIN, BA], "https://www.northerntrust.com/united-states/about-us/careers", wd_tenants=["northerntrust"], wd_wds=["wd1"], wd_boards=["NT_Careers"]),
    c("Franklin Templeton", [FIN, BA], "https://www.franklintempletoncareers.com/", wd_tenants=["franklintempleton"], wd_wds=["wd1"], wd_boards=["FT_External"]),
    c("Invesco", [FIN, BA], "https://www.invesco.com/corporate/en/careers.html", wd_tenants=["invesco"], wd_wds=["wd1"], wd_boards=["Invesco"]),
    c("T. Rowe Price", [FIN, BA], "https://www.troweprice.com/en/us/careers", wd_tenants=["troweprice"], wd_wds=["wd5"], wd_boards=["TRowePrice"]),
    c("Wellington Management", [FIN, BA], "https://www.wellington.com/en/careers", wd_tenants=["wellington"], wd_wds=["wd5"], wd_boards=["External"]),
    c("D. E. Shaw India", [FIN, BA], "https://www.deshawindia.com/careers", non_api=True),
    c("Tower Research Capital", [FIN, BA], "https://www.tower-research.com/open-positions", gh=["towerresearchcapital"]),
    c("WorldQuant", [FIN, BA], "https://www.worldquant.com/careers/", gh=["worldquant"]),
    c("Millennium Management", [FIN, BA], "https://www.mlp.com/careers/", non_api=True),
    c("Bain Capital", [FIN, BA], "https://www.baincapital.com/careers", non_api=True),
    c("Blackstone", [FIN, BA], "https://www.blackstone.com/careers/", wd_tenants=["blackstone"], wd_wds=["wd1"], wd_boards=["Blackstone_Careers"]),
    c("KKR", [FIN, BA], "https://www.kkr.com/careers", gh=["kkr"]),
    c("Arcesium", [FIN, BA], "https://www.arcesium.com/careers", non_api=True),
    c("Acuity Knowledge Partners", [FIN, BA], "https://www.acuitykp.com/careers/", sr=["AcuityKnowledgePartners"]),
    c("TresVista", [FIN, BA], "https://www.tresvista.com/careers/", non_api=True),
    c("Evalueserve", [FIN, BA], "https://www.evalueserve.com/careers/", sr=["Evalueserve"]),
    c("Synchrony", [FIN, BA], "https://www.synchronycareers.com/", wd_tenants=["synchrony"], wd_wds=["wd5"], wd_boards=["SynchronyCareers"]),
    c("Discover Financial", [FIN, BA], "https://jobs.discover.com/", wd_tenants=["discover"], wd_wds=["wd5"], wd_boards=["Discover"]),
    c("Capital One", [FIN, BA, PM], "https://www.capitalonecareers.com/", wd_tenants=["capitalone"], wd_wds=["wd1"], wd_boards=["Capital_One"]),
    c("NatWest Group", [FIN, BA], "https://jobs.natwestgroup.com/", wd_tenants=["natwest"], wd_wds=["wd3"], wd_boards=["NatWestGroup"]),
    c("ANZ", [FIN, BA], "https://www.anz.com.au/careers/", non_api=True),
    c("DBS Bank", [FIN, BA, PM], "https://www.dbs.com/careers/", non_api=True),
    c("HDFC Bank", [FIN, BA, PM], "https://www.hdfcbank.com/personal/about-us/careers", non_api=True),
    c("ICICI Bank", [FIN, BA, PM], "https://www.icicicareers.com/", non_api=True),
    c("Axis Bank", [FIN, BA, PM], "https://www.axisbank.com/careers", non_api=True),
    c("Kotak Mahindra Bank", [FIN, BA, PM], "https://www.kotak.com/en/careers.html", non_api=True),
    c("Bajaj Finserv", [FIN, BA, PM], "https://www.bajajfinserv.in/careers", non_api=True),
    c("IDFC FIRST Bank", [FIN, BA, PM], "https://www.idfcfirstbank.com/careers", non_api=True),
    c("IndusInd Bank", [FIN, BA], "https://www.indusind.com/in/en/personal/careers.html", non_api=True),
    c("Yes Bank", [FIN, BA], "https://www.yesbank.in/about-us/careers", non_api=True),
    c("SBI Card", [FIN, BA], "https://www.sbicard.com/en/who-we-are/careers.page", non_api=True),
    c("Motilal Oswal", [FIN, BA], "https://www.motilaloswal.com/careers", non_api=True),
    c("IIFL Finance", [FIN, BA], "https://www.iifl.com/careers", non_api=True),
    c("Edelweiss", [FIN, BA], "https://www.edelweissfin.com/careers", non_api=True),
    c("Avendus Capital", [FIN, BA], "https://www.avendus.com/india/careers", non_api=True),
    c("JM Financial", [FIN, BA], "https://www.jmfl.com/careers", non_api=True),

    # === 6. ADDITIONAL HIGH-GROWTH INDIA STARTUPS & GLOBAL TECH ===
    c("Koo", [PM, BA], "https://www.kooapp.com/careers", lever=["koo"]),
    c("CredAvenue (Yubi)", [PM, BA, FIN], "https://www.go-yubi.com/careers/", lever=["yubi", "credavenue"]),
    c("Rupeek", [PM, BA, FIN], "https://rupeek.com/careers", lever=["rupeek"]),
    c("PayU", [PM, BA, FIN], "https://corporate.payu.com/careers/", sr=["PayU"]),
    c("MobiKwik", [PM, BA, FIN], "https://www.mobikwik.com/careers", lever=["mobikwik"]),
    c("Freecharge", [PM, BA, FIN], "https://www.freecharge.in/careers", non_api=True),
    c("Simpl", [PM, BA, FIN], "https://getsimpl.com/careers", lever=["simpl", "getsimpl"]),
    c("LazyPay (PayU Finance)", [PM, BA, FIN], "https://www.lazypay.in/careers", sr=["PayU"]),
    c("Uni Cards", [PM, BA, FIN], "https://www.uni.cards/careers", lever=["unicards"]),
    c("OneCard (FPL)", [PM, BA, FIN], "https://www.getonecard.app/careers/", lever=["onecard"]),
    c("Jar", [PM, BA, FIN], "https://www.myjar.app/careers", lever=["jar"]),
    c("Refyne", [PM, BA, FIN], "https://www.refyne.co.in/careers", lever=["refyne"]),
    c("Kodo", [PM, BA, FIN], "https://www.kodo.com/careers", lever=["kodo"]),
    c("Karbon Card", [PM, BA, FIN], "https://www.karboncard.com/careers", lever=["karbon"]),
    c("Vayana Network", [FIN, BA], "https://vayana.com/careers/", lever=["vayana"]),
    c("Progcap", [FIN, BA], "https://www.progcap.com/careers", lever=["progcap"]),
    c("Oxyzo", [FIN, BA], "https://www.oxyzo.in/careers", lever=["oxyzo"]),
    c("Aye Finance", [FIN, BA], "https://www.ayefin.com/careers", non_api=True),
    c("Five-Star Business Finance", [FIN, BA], "https://fivestargroup.in/careers/", non_api=True),
    c("Turtlemint", [PM, BA, FIN], "https://www.turtlemint.com/careers/", lever=["turtlemint"]),
    c("Onsurity", [PM, BA, FIN], "https://www.onsurity.com/careers", lever=["onsurity"]),
    c("Plum", [PM, BA, FIN], "https://www.plumhq.com/careers", ashby=["plum"], lever=["plumhq"]),
    c("Loop Health", [PM, BA], "https://www.loophealth.com/careers", lever=["loophealth"], gh=["loophealth"]),
    c("Even Healthcare", [PM, BA, SC], "https://even.in/careers", lever=["even"]),
    c("Orange Health Labs", [SC, BA, PM], "https://www.orangehealth.in/careers", lever=["orangehealth"]),
    c("Tata Digital (Tata Neu)", [PM, BA, SC], "https://www.tatadigital.com/careers", non_api=True),
    c("JioMart / Jio Platforms", [PM, BA, SC], "https://careers.jio.com/", non_api=True),
    c("Reliance Retail", [SC, BA, FIN], "https://relianceretail.com/careers.html", non_api=True),
    c("Trent (Westside/Zudio)", [SC, BA, FIN], "https://trentlimited.com/pages/careers", non_api=True),
    c("Avenue Supermarts (DMart)", [SC, BA, FIN], "https://www.dmartindia.com/careers", non_api=True),
    c("Shoppers Stop", [SC, BA], "https://www.shoppersstop.com/careers", non_api=True),
    c("Titan Company", [SC, BA, FIN], "https://www.titancompany.in/careers", non_api=True),
    c("Page Industries (Jockey)", [SC, BA], "https://www.jockey.in/pages/careers", non_api=True),
    c("Arvind Fashions", [SC, BA], "https://www.arvindfashions.com/careers/", non_api=True),
    c("Aditya Birla Fashion & Retail", [SC, BA, FIN], "https://www.abfrl.com/careers/", non_api=True),
    c("Zilingo", [SC, BA], "https://zilingo.com/en-in/careers", non_api=True),
    c("Furlenco", [SC, BA, PM], "https://www.furlenco.com/careers", lever=["furlenco"]),
    c("RentoMojo", [SC, BA, PM], "https://www.rentomojo.com/careers", lever=["rentomojo"]),
    c("Pepperfry", [SC, BA, PM], "https://www.pepperfry.com/careers.html", lever=["pepperfry"]),
    c("Urban Ladder", [SC, BA, PM], "https://www.urbanladder.com/careers", non_api=True),
    c("Fabindia", [SC, BA], "https://www.fabindia.com/careers", non_api=True),
    c("Bewakoof", [SC, BA, PM], "https://www.bewakoof.com/careers", lever=["bewakoof"]),
    c("Snitch", [SC, BA, PM], "https://www.snitch.co.in/pages/careers", non_api=True),
    c("Bombay Shaving Company", [SC, BA], "https://www.bombayshavingcompany.com/pages/careers", non_api=True),
    c("Plum Goodness", [SC, BA], "https://plumgoodness.com/pages/careers", non_api=True),
    c("Minimalist", [SC, BA, PM], "https://beminimalist.co/pages/careers", non_api=True),
    c("Pilgrim", [SC, BA], "https://discoverpilgrim.com/pages/careers", non_api=True),
    c("Lenskart Solutions", [SC, BA, PM], "https://hiring.lenskart.com/", non_api=True),
    c("BlueStone", [SC, BA, PM], "https://www.bluestone.com/careers.html", lever=["bluestone"]),
    c("CaratLane", [SC, BA, PM], "https://www.caratlane.com/careers", non_api=True),
    c("Melorra", [SC, BA], "https://www.melorra.com/careers", non_api=True),
    c("Giva", [SC, BA], "https://www.giva.co/pages/careers", non_api=True),
    c("Kult", [PM, BA, SC], "https://kult.app/careers", lever=["kult"]),
    c("Smytten", [PM, BA, SC], "https://smytten.com/careers", lever=["smytten"]),
    c("Tira Beauty", [PM, BA, SC], "https://www.tirabeauty.com/careers", non_api=True),
    c("ZestMoney", [FIN, BA], "https://www.zestmoney.in/careers/", non_api=True),
    c("Staqu", [PM, BA], "https://www.staqu.com/careers/", non_api=True),
    c("SigTuple", [PM, BA], "https://sigtuple.com/careers/", lever=["sigtuple"]),
    c("Qure.ai", [PM, BA], "https://www.qure.ai/careers", lever=["qure"], gh=["qureai"]),
    c("Niramai", [PM, BA], "https://www.niramai.com/careers/", non_api=True),
    c("Perfios Software", [PM, BA, FIN], "https://www.perfios.com/careers/", non_api=True),
    c("Signzy", [PM, BA, FIN], "https://www.signzy.com/careers/", lever=["signzy"]),
    c("Bureau", [PM, BA, FIN], "https://www.bureau.id/careers", ashby=["bureau"], lever=["bureau"]),
    c("HyperVerge", [PM, BA], "https://www.hyperverge.co/careers/", lever=["hyperverge"]),
    c("IDfy", [PM, BA, FIN], "https://www.idfy.com/careers/", lever=["idfy"]),
    c("Sprinto", [PM, BA], "https://sprinto.com/careers/", ashby=["sprinto"], gh=["sprinto"]),
    c("Scrut Automation", [PM, BA], "https://www.scrut.io/careers", ashby=["scrut"], lever=["scrut"]),
    c("Vanta", [PM, BA], "https://www.vanta.com/careers", ashby=["vanta"]),
    c("Drata", [PM, BA], "https://drata.com/careers", ashby=["drata"], gh=["drata"]),
    c("HighRadius", [PM, BA, FIN], "https://www.highradius.com/about/careers/", non_api=True),
    c("Tekion", [PM, BA], "https://tekion.com/careers", gh=["tekion"], lever=["tekion"]),
    c("Acko Technology", [PM, BA], "https://www.acko.com/careers/", non_api=True),
    c("Mindtickle", [PM, BA], "https://www.mindtickle.com/careers/", gh=["mindtickle"], lever=["mindtickle"]),
    c("Leadsquared", [PM, BA], "https://www.leadsquared.com/careers/", lever=["leadsquared"]),
    c("Wingify (VWO)", [PM, BA], "https://wingify.com/careers/", gh=["wingify"], lever=["wingify"]),
    c("Hasura", [PM, BA], "https://hasura.io/careers/", gh=["hasura"], ashby=["hasura"]),
    c("Appsmith", [PM, BA], "https://www.appsmith.com/careers", ashby=["appsmith"], gh=["appsmith"]),
    c("Testsigma", [PM, BA], "https://testsigma.com/careers", lever=["testsigma"]),
    c("LambdaTest", [PM, BA], "https://www.lambdatest.com/careers", lever=["lambdatest"]),
    c("Hevo Data", [PM, BA], "https://hevodata.com/careers/", lever=["hevodata"]),
    c("Atlan", [PM, BA], "https://atlan.com/careers/", ashby=["atlan"], gh=["atlan"]),
    c("Rocketlane", [PM, BA], "https://www.rocketlane.com/careers", ashby=["rocketlane"], lever=["rocketlane"]),
    c("Toplyne", [PM, BA], "https://www.toplyne.io/careers", ashby=["toplyne"]),
    c("Kula", [PM, BA], "https://www.kula.ai/careers", ashby=["kula"]),
    c("Everstage", [PM, BA, FIN], "https://www.everstage.com/careers", ashby=["everstage"], lever=["everstage"]),
    c("Sprinklr", [PM, BA], "https://www.sprinklr.com/careers/", gh=["sprinklr"]),
    c("Sirion", [PM, BA], "https://www.sirion.ai/careers/", lever=["sirion"], gh=["sirionlabs"]),
    c("ContractPodAi", [PM, BA], "https://contractpodai.com/careers/", lever=["contractpodai"]),
    c("Vymo", [PM, BA], "https://www.getvymo.com/careers", lever=["vymo"]),
    c("FarEye", [SC, BA, PM], "https://fareye.com/careers", lever=["fareye"]),
    c("Locus", [SC, BA, PM], "https://locus.sh/careers/", lever=["locus"], gh=["locus"]),
    c("Shipsу", [SC, BA, PM], "https://shipsy.io/careers/", lever=["shipsy"]),
    c("FourKites", [SC, BA, PM], "https://www.fourkites.com/careers/", gh=["fourkites"], lever=["fourkites"]),
    c("o9 Solutions", [SC, BA, PM], "https://o9solutions.com/careers/", sr=["o9Solutions"]),
    c("Kinaxis", [SC, BA, PM], "https://www.kinaxis.com/en/careers", wd_tenants=["kinaxis"], wd_wds=["wd3"], wd_boards=["Kinaxis"]),
    c("Coupa", [SC, BA, PM], "https://careers.coupa.com/", sr=["Coupa"]),
    c("Blue Yonder", [SC, BA, PM], "https://blueyonder.com/careers", wd_tenants=["jda"], wd_wds=["wd5"], wd_boards=["BlueYonder"]),
    c("Manhattan Associates", [SC, BA, PM], "https://www.manh.com/about-us/careers", wd_tenants=["manh"], wd_wds=["wd1"], wd_boards=["ManhattanAssociates"]),
    c("Gartner India", [BA, PM], "https://jobs.gartner.com/", non_api=True),
    c("Cvent", [PM, BA], "https://www.cvent.com/en/careers", wd_tenants=["cvent"], wd_wds=["wd1"], wd_boards=["Cvent"]),
    c("Sabre", [PM, BA], "https://www.sabre.com/careers/", wd_tenants=["sabre"], wd_wds=["wd1"], wd_boards=["Sabre"]),
    c("Amadeus", [PM, BA], "https://jobs.amadeus.com/", wd_tenants=["amadeus"], wd_wds=["wd3"], wd_boards=["jobs"]),
    c("MakeMyTrip (Goibibo)", [PM, BA], "https://careers.makemytrip.com/", non_api=True),
    c("Yatra", [PM, BA], "https://www.yatra.com/careers", non_api=True),
    c("Cleartrip", [PM, BA], "https://www.cleartrip.com/careers", non_api=True),
    c("RedBus", [PM, BA], "https://www.redbus.in/info/careers", non_api=True),
    c("Abhibus", [PM, BA], "https://www.abhibus.com/careers", non_api=True),
    c("ixigo (ConfirmTkt)", [PM, BA], "https://www.ixigo.com/about/careers", non_api=True),
    c("Zopper", [PM, BA, FIN], "https://www.zopper.com/careers", lever=["zopper"]),
    c("InsuranceDekho", [PM, BA, FIN], "https://www.insurancedekho.com/careers", lever=["insurancedekho"]),
    c("Coverfox", [PM, BA, FIN], "https://www.coverfox.com/careers/", non_api=True),
    c("RenewBuy", [PM, BA, FIN], "https://www.renewbuy.com/careers", non_api=True),
    c("BimaPe", [PM, BA, FIN], "https://bimape.com/careers", non_api=True),
    c("Grip Invest", [FIN, BA, PM], "https://www.gripinvest.in/careers", lever=["gripinvest"]),
    c("Wint Wealth", [FIN, BA, PM], "https://www.wintwealth.com/careers/", lever=["wintwealth"]),
    c("Jiraaf", [FIN, BA], "https://www.jiraaf.com/careers", lever=["jiraaf"]),
    c("CredFlow", [FIN, BA, PM], "https://credflow.in/careers", lever=["credflow"]),
    c("Razorpay Rize", [PM, BA, FIN], "https://razorpay.com/jobs/", non_api=True),
    c("Dhan", [PM, BA, FIN], "https://dhan.co/careers", lever=["dhan"]),
    c("Upstox", [PM, BA, FIN], "https://upstox.com/careers/", lever=["upstox"]),
    c("Angel One", [PM, BA, FIN], "https://www.angelone.in/careers", non_api=True),
    c("5paisa", [PM, BA, FIN], "https://www.5paisa.com/careers", non_api=True),
    c("Paytm Money", [PM, BA, FIN], "https://www.paytmmoney.com/careers", non_api=True),
    c("Kuvera", [PM, BA, FIN], "https://kuvera.in/careers", non_api=True),
    c("ET Money", [PM, BA, FIN], "https://www.etmoney.com/careers", non_api=True),
    c("Scripbox", [PM, BA, FIN], "https://scripbox.com/careers/", lever=["scripbox"]),
    c("Dezerv", [FIN, BA, PM], "https://www.dezerv.in/careers/", lever=["dezerv"]),
    c("Powerplay", [SC, BA, PM], "https://getpowerplay.in/careers", lever=["powerplay"]),
    c("Bizongo", [SC, BA, PM], "https://www.bizongo.com/careers", lever=["bizongo"]),
    c("ProcMart", [SC, BA], "https://www.procmart.com/careers", non_api=True),
    c("Aeris", [SC, BA, PM], "https://www.aeris.com/careers/", gh=["aeris"]),
    c("Rivigo", [SC, BA], "https://www.rivigo.com/careers/", non_api=True),
    c("LoadShare", [SC, BA], "https://www.loadshare.net/careers", lever=["loadshare"]),
    c("Pidge", [SC, BA, PM], "https://pidge.in/careers", lever=["pidge"]),
    c("Zypp Electric", [SC, BA, PM], "https://zypp.app/careers", lever=["zypp"]),
    c("Yulu", [SC, BA, PM], "https://www.yulu.bike/careers", lever=["yulu"]),
    c("Bounce", [SC, BA, PM], "https://bounceshare.com/careers", lever=["bounce"]),
    c("Ultraviolette", [SC, PM], "https://www.ultraviolette.com/careers", non_api=True),
    c("Simple Energy", [SC, PM], "https://www.simpleenergy.in/careers", non_api=True),
    c("Revolt Motors", [SC, PM], "https://www.revoltmotors.com/careers", non_api=True),
    c("Euler Motors", [SC, BA], "https://www.eulermotors.com/careers", lever=["eulermotors"]),
    c("Altigreen", [SC, BA], "https://www.altigreen.com/careers", non_api=True),
    c("Log9 Materials", [SC, BA], "https://www.log9materials.com/careers/", non_api=True),
    c("Exponent Energy", [SC, BA], "https://www.exponent.energy/careers", lever=["exponentenergy"]),
    c("Matter", [SC, PM], "https://matter.in/careers", non_api=True),
    c("Tork Motors", [SC, PM], "https://torkmotors.com/careers", non_api=True),
    c("Airtel (Bharti Airtel)", [PM, BA, SC, FIN], "https://www.airtel.in/careers/", non_api=True),
    c("Vi (Vodafone Idea)", [BA, FIN, SC], "https://www.myvi.in/careers", non_api=True),
    c("Jio", [PM, BA, SC, FIN], "https://careers.jio.com/", non_api=True),
    c("IndiGo (InterGlobe)", [SC, BA, FIN], "https://www.goindigo.in/careers.html", non_api=True),
    c("Air India", [SC, BA, FIN, PM], "https://www.airindia.com/in/en/about-us/careers.html", non_api=True),
    c("Akasa Air", [SC, BA, FIN], "https://www.akasaair.com/careers", non_api=True),
    c("Vistara", [SC, BA], "https://www.airvistara.com/in/en/careers", non_api=True),
    c("Blue Dart", [SC, BA, FIN], "https://www.bluedart.com/careers", non_api=True),
    c("DTDC", [SC, BA], "https://www.dtdc.in/careers.asp", non_api=True),
    c("Gati (Allcargo)", [SC, BA], "https://www.gati.com/careers/", non_api=True),
    c("TCI (Transport Corp of India)", [SC, BA, FIN], "https://tcil.com/tcil/careers.html", non_api=True),
    c("Container Corp of India (CONCOR)", [SC, FIN], "https://concorindia.co.in/careers.aspx", non_api=True),
    c("Apollo Hospitals", [SC, BA, FIN], "https://www.apollohospitals.com/careers/", non_api=True),
    c("Manipal Hospitals", [SC, BA, FIN], "https://www.manipalhospitals.com/careers/", non_api=True),
    c("Dr. Reddy's Laboratories", [SC, BA, FIN], "https://careers.drreddys.com/", non_api=True),
    c("Sun Pharma", [SC, BA, FIN], "https://sunpharma.com/careers/", non_api=True),
    c("Cipla", [SC, BA, FIN], "https://www.cipla.com/careers", non_api=True),
    c("Lupin", [SC, BA, FIN], "https://www.lupin.com/careers/", non_api=True),
    c("Biocon", [SC, BA, FIN], "https://www.biocon.com/careers/", non_api=True),
    c("Pfizer India", [SC, BA, FIN], "https://www.pfizer.com/about/careers", wd_tenants=["pfizer"], wd_wds=["wd1"], wd_boards=["PfizerCareers"]),
    c("Novartis India", [SC, BA, FIN], "https://www.novartis.com/careers", non_api=True),
    c("AstraZeneca India", [SC, BA, FIN], "https://careers.astrazeneca.com/", wd_tenants=["astrazeneca"], wd_wds=["wd3"], wd_boards=["Careers"]),
    c("GSK India", [SC, BA, FIN], "https://www.gsk.com/en-gb/careers/", wd_tenants=["gsk"], wd_wds=["wd5"], wd_boards=["GSKCareers"]),
    c("Sanofi India", [SC, BA, FIN], "https://www.sanofi.com/en/careers", wd_tenants=["sanofi"], wd_wds=["wd3"], wd_boards=["SanofiCareers"]),
    c("Roche India", [SC, BA, FIN], "https://careers.roche.com/", wd_tenants=["roche"], wd_wds=["wd3"], wd_boards=["roche-ext"]),
    c("Abbott India", [SC, BA, FIN], "https://www.jobs.abbott/", wd_tenants=["abbott"], wd_wds=["wd5"], wd_boards=["abbottcareers"]),
    c("Medtronic India", [SC, BA, FIN], "https://jobs.medtronic.com/", wd_tenants=["medtronic"], wd_wds=["wd1"], wd_boards=["MedtronicCareers"]),

    # === 7. EXPANDED 150+ INDIA-HIRING COMPANIES (SAAS, STARTUPS, FINTECH, CONSULTING, LOGISTICS, E-COMMERCE) ===
    c("Zeta Global", [PM, BA], "https://www.zetaglobal.com/careers/", gh=["zetaglobal"]),
    c("Khoros", [PM, BA], "https://khoros.com/about/careers", gh=["khoros"]),
    c("ChargePoint", [PM, BA, SC], "https://www.chargepoint.com/about/opportunities", gh=["chargepoint"]),
    c("Samsara", [PM, BA, SC], "https://www.samsara.com/company/careers", gh=["samsara"]),
    c("Toast India", [PM, BA], "https://careers.toasttab.com/", gh=["toast"]),
    c("Procore", [PM, BA], "https://www.procore.com/jobs", gh=["procore"]),
    c("Braze", [PM, BA], "https://www.braze.com/company/careers", gh=["braze"]),
    c("Amplitude", [PM, BA], "https://amplitude.com/careers", gh=["amplitude"]),
    c("Mixpanel", [PM, BA], "https://mixpanel.com/jobs/", gh=["mixpanel"]),
    c("Segment (Twilio)", [PM, BA], "https://www.twilio.com/en-us/company/jobs", gh=["twilio"]),
    c("Contentful", [PM, BA], "https://www.contentful.com/careers/", gh=["contentful"]),
    c("Algolia", [PM, BA], "https://www.algolia.com/careers/", gh=["algolia"]),
    c("LaunchDarkly", [PM, BA], "https://launchdarkly.com/careers/", gh=["launchdarkly"]),
    c("Snyk", [PM, BA], "https://snyk.io/careers/", gh=["snyk"]),
    c("Wiz", [PM, BA], "https://www.wiz.io/careers", ashby=["wiz"]),
    c("Lacework", [PM, BA], "https://www.lacework.com/careers/", gh=["lacework"]),
    c("SentinelOne", [PM, BA], "https://www.sentinelone.com/jobs/", gh=["sentinelone"]),
    c("Harness", [PM, BA], "https://www.harness.io/company/careers", lever=["harness"], gh=["harness"]),
    c("Postman India", [PM, BA], "https://www.postman.com/company/careers/", gh=["postman"]),
    c("Kong", [PM, BA], "https://konghq.com/careers", gh=["kong"]),
    c("Grafana Labs", [PM, BA], "https://grafana.com/about/careers/", gh=["grafanalabs"]),
    c("HashiCorp", [PM, BA], "https://www.hashicorp.com/careers", gh=["hashicorp"]),
    c("CircleCI", [PM, BA], "https://circleci.com/careers/", gh=["circleci"]),
    c("Buildkite", [PM, BA], "https://buildkite.com/careers", gh=["buildkite"]),
    c("Sourcegraph", [PM, BA], "https://about.sourcegraph.com/jobs", gh=["sourcegraph"]),
    c("Retool", [PM, BA], "https://retool.com/careers", gh=["retool"]),
    c("Weights & Biases", [PM, BA], "https://wandb.ai/site/careers", gh=["wandb"]),
    c("Scale AI", [PM, BA], "https://scale.com/careers", gh=["scaleai"]),
    c("Hugging Face", [PM, BA], "https://huggingface.co/jobs", workable=["huggingface"]),
    c("Anthropic", [PM, BA], "https://www.anthropic.com/careers", gh=["anthropic"]),
    c("OpenAI", [PM, BA], "https://openai.com/careers/", ashby=["openai"]),
    c("Perplexity", [PM, BA], "https://www.perplexity.ai/hub/careers", ashby=["perplexity"]),
    c("Cursor (Anysphere)", [PM, BA], "https://www.cursor.com/careers", ashby=["anysphere"]),
    c("ElevenLabs", [PM, BA], "https://elevenlabs.io/careers", ashby=["elevenlabs"]),
    c("Glean", [PM, BA], "https://www.glean.com/careers", gh=["gleanwork"]),
    c("Moveworks", [PM, BA], "https://www.moveworks.com/company/careers", gh=["moveworks"]),
    c("observe.ai", [PM, BA], "https://www.observe.ai/careers", gh=["observeai"], lever=["observeai"]),
    c("Kore.ai", [PM, BA], "https://kore.ai/careers/", gh=["koreai"], workable=["koreai"]),
    c("Mad Street Den", [PM, BA], "https://www.madstreetden.com/careers/", workable=["madstreetden"]),
    c("Kuku FM", [PM, BA], "https://kukufm.com/careers", lever=["kukufm"]),
    c("Pocket FM", [PM, BA], "https://www.pocketfm.com/careers", lever=["pocketfm"], gh=["pocketfm"]),
    c("Pratilipi", [PM, BA], "https://www.pratilipi.com/careers", lever=["pratilipi"]),
    c("Headout", [PM, BA, SC], "https://www.headout.com/careers/", lever=["headout"], workable=["headout"]),
    c("Klook", [PM, BA], "https://www.klook.com/careers/", gh=["klook"]),
    c("Skyscanner", [PM, BA], "https://www.skyscanner.net/jobs", gh=["skyscanner"]),
    c("Hopper", [PM, BA], "https://www.hopper.com/careers", ashby=["hopper"], lever=["hopper"]),
    c("Omio", [PM, BA], "https://www.omio.com/jobs", gh=["omio"]),
    c("GetYourGuide", [PM, BA], "https://www.getyourguide.careers/", gh=["getyourguide"]),
    c("WiseTech Global", [SC, BA, PM], "https://www.wisetechglobal.com/careers/", workable=["wisetechglobal"]),
    c("Project44", [SC, BA, PM], "https://www.project44.com/careers/", gh=["project44"]),
    c("Flexport", [SC, BA, PM], "https://www.flexport.com/careers/", gh=["flexport"]),
    c("Convoy", [SC, BA], "https://convoy.com/careers/", gh=["convoy"]),
    c("ShipBob", [SC, BA, PM], "https://www.shipbob.com/careers/", gh=["shipbob"]),
    c("Delhivery Tech", [SC, BA, PM], "https://www.delhivery.com/careers/", workable=["delhivery"]),
    c("Shadowfax Tech", [SC, BA, PM], "https://www.shadowfax.in/careers", workable=["shadowfax"]),
    c("Porter Tech", [SC, BA, PM], "https://porter.in/careers", workable=["porter"]),
    c("Shiprocket Tech", [SC, BA, PM], "https://www.shiprocket.in/careers/", workable=["shiprocket"]),
    c("Keka HR", [PM, BA], "https://www.keka.com/careers", workable=["keka"]),
    c("GreytHR", [PM, BA], "https://www.greythr.com/careers/", workable=["greythr"]),
    c("Zoho Corp", [PM, BA], "https://www.zoho.com/careers/", non_api=True),
    c("Wingify", [PM, BA], "https://wingify.com/careers/", workable=["wingify"]),
    c("VWO", [PM, BA], "https://vwo.com/careers/", workable=["vwo"]),
    c("Hevo", [PM, BA], "https://hevodata.com/careers/", workable=["hevodata"]),
    c("SigNoz", [PM, BA], "https://signoz.io/careers/", ashby=["signoz"]),
    c("Chatwoot", [PM, BA], "https://www.chatwoot.com/careers/", ashby=["chatwoot"]),
    c("Cal.com", [PM, BA], "https://cal.com/jobs", ashby=["cal"]),
    c("PostHog", [PM, BA], "https://posthog.com/careers", ashby=["posthog"]),
    c("Plane", [PM, BA], "https://plane.so/careers", ashby=["plane"]),
    c("Dovetail", [PM, BA], "https://dovetail.com/careers/", ashby=["dovetail"]),
    c("Miro", [PM, BA], "https://miro.com/careers/", gh=["realtimeboard"]),
    c("Monday.com", [PM, BA], "https://monday.com/careers", gh=["monday"]),
    c("ClickUp", [PM, BA], "https://clickup.com/careers", gh=["clickup"]),
    c("Loom", [PM, BA], "https://www.loom.com/careers", gh=["loom"]),
    c("Webflow", [PM, BA], "https://webflow.com/careers", gh=["webflow"]),
    c("Zapier", [PM, BA], "https://zapier.com/jobs", gh=["zapier"]),
    c("Make (Integromat)", [PM, BA], "https://www.make.com/en/careers", recruitee=["make"]),
    c("Pipedrive", [PM, BA], "https://www.pipedrive.com/en/jobs", recruitee=["pipedrive"], gh=["pipedrive"]),
    c("Hotjar", [PM, BA], "https://careers.hotjar.com/", recruitee=["hotjar"]),
    c("Typeform", [PM, BA], "https://www.typeform.com/careers/", gh=["typeform"]),
    c("Intercom", [PM, BA], "https://www.intercom.com/careers", gh=["intercom"]),
    c("Freshbooks", [PM, BA, FIN], "https://www.freshbooks.com/careers", gh=["freshbooks"]),
    c("Xero", [PM, BA, FIN], "https://www.xero.com/careers/", gh=["xero"]),
    c("Wave Financial", [PM, BA, FIN], "https://www.waveapps.com/careers", gh=["wave"]),
    c("Mercury", [PM, BA, FIN], "https://mercury.com/jobs", gh=["mercury"]),
    c("Ramp", [PM, BA, FIN], "https://ramp.com/careers", ashby=["ramp"]),
    c("Carta", [PM, BA, FIN], "https://carta.com/careers/", gh=["carta"]),
    c("Rippling India", [PM, BA, FIN], "https://www.rippling.com/careers", ashby=["rippling"]),
    c("Remote.com", [PM, BA], "https://remote.com/careers", gh=["remotecom"]),
    c("Oyster HR", [PM, BA], "https://www.oysterhr.com/careers", gh=["oyster"]),
    c("Papaya Global", [PM, BA, FIN], "https://www.papayaglobal.com/careers/", gh=["papayaglobal"]),
    c("Multiplier", [PM, BA], "https://www.usemultiplier.com/careers", lever=["multiplier"], ashby=["multiplier"]),
    c("Skuad", [PM, BA], "https://www.skuad.io/careers", workable=["skuad"]),
    c("Keka Technologies", [PM, BA], "https://www.keka.com/careers", non_api=True),
    c("Razorpay POS (Ezetap)", [PM, BA, FIN], "https://corp.ezetap.com/careers", lever=["ezetap"]),
    c("Paytm Payments", [PM, BA, FIN], "https://paytm.com/careers/", non_api=True),
    c("Pine Labs Tech", [PM, BA, FIN], "https://www.pinelabs.com/careers", workable=["pinelabs"]),
    c("M2P Fintech", [PM, BA, FIN], "https://m2pfintech.com/careers", workable=["m2pfintech"]),
    c("Yubi", [PM, BA, FIN], "https://www.go-yubi.com/careers/", workable=["yubi"]),
    c("Lendingkart Tech", [PM, BA, FIN], "https://www.lendingkart.com/careers/", workable=["lendingkart"]),
    c("InCred Finance", [FIN, BA], "https://www.incred.com/careers/", non_api=True),
    c("Kisetsu Saison Finance", [FIN, BA], "https://creditsaison.in/careers/", lever=["creditsaison"]),
    c("Navi Technologies", [PM, BA, FIN], "https://www.navi.com/careers", workable=["navi"]),
    c("PayNearby", [PM, BA, FIN], "https://paynearby.in/careers/", non_api=True),
    c("Spice Money", [PM, BA, FIN], "https://www.spicemoney.com/careers", non_api=True),
    c("Fino Payments Bank", [FIN, BA], "https://www.finobank.com/careers", non_api=True),
    c("Airtel Payments Bank", [PM, BA, FIN], "https://www.airtel.in/bank/careers", non_api=True),
    c("Jio Financial Services", [FIN, BA, PM], "https://www.jfs.in/careers/", non_api=True),
    c("Groww Broking", [PM, BA, FIN], "https://groww.in/careers", workable=["groww"]),
    c("DhanHQ", [PM, BA, FIN], "https://dhan.co/careers", workable=["dhan"]),
    c("Kite (Zerodha Tech)", [PM, BA], "https://zerodha.com/careers/", non_api=True),
    c("Sensibull", [PM, BA, FIN], "https://sensibull.com/careers", lever=["sensibull"]),
    c("Streak Tech", [PM, BA, FIN], "https://www.streak.tech/careers", non_api=True),
    c("Tijori Finance", [FIN, BA], "https://www.tijorifinance.com/careers", non_api=True),
    c("Screener.in", [FIN, BA], "https://www.screener.in/", non_api=True),
    c("Tickertape", [PM, BA, FIN], "https://www.smallcase.com/careers/", lever=["smallcase"]),
    c("StockGro", [PM, BA, FIN], "https://www.stockgro.club/careers", lever=["stockgro"]),
    c("Jar App", [PM, BA, FIN], "https://www.myjar.app/careers", workable=["jar"]),
    c("Gullak Money", [PM, BA, FIN], "https://gullak.money/careers", lever=["gullak"]),
    c("Fi.Money", [PM, BA, FIN], "https://fi.money/careers", ashby=["epifi"]),
    c("Niyo Solutions", [PM, BA, FIN], "https://goniyo.com/careers/", workable=["niyo"]),
    c("Scapia", [PM, BA, FIN], "https://www.scapia.cards/careers", lever=["scapia"], ashby=["scapia"]),
    c("One97 Communications", [PM, BA], "https://paytm.com/careers/", non_api=True),
    c("Meesho Tech", [PM, BA, SC], "https://www.meesho.io/jobs", workable=["meesho"]),
    c("DealsShare", [SC, BA], "https://www.dealshare.in/careers", lever=["dealshare"]),
    c("CityMall", [SC, BA, PM], "https://www.citymall.live/careers", lever=["citymall"]),
    c("Apna", [PM, BA], "https://apna.co/careers", lever=["apna"], gh=["apna"]),
    c("WorkIndia", [PM, BA], "https://www.workindia.in/careers/", lever=["workindia"]),
    c("Cuemath", [PM, BA], "https://www.cuemath.com/careers/", lever=["cuemath"]),
    c("Toppr", [PM, BA], "https://www.toppr.com/jobs/", non_api=True),
    c("Lead School", [PM, BA, SC], "https://leadschool.in/careers/", lever=["leadschool"]),
    c("Classplus", [PM, BA], "https://classplusapp.com/careers", lever=["classplus"]),
    c("Teachmint", [PM, BA], "https://www.teachmint.com/careers", lever=["teachmint"]),
    c("Toddle", [PM, BA], "https://www.toddleapp.com/careers", lever=["toddle"], ashby=["toddle"]),
    c("Quizizz", [PM, BA], "https://quizizz.com/jobs", lever=["quizizz"], gh=["quizizz"]),
    c("Kahoot!", [PM, BA], "https://kahoot.com/careers/", workable=["kahoot"]),
    c("BrightChamps", [PM, BA], "https://brightchamps.com/careers", lever=["brightchamps"]),
    c("Masai School", [PM, BA], "https://www.masaischool.com/careers", lever=["masaischool"]),
    c("Newton School", [PM, BA], "https://www.newtonschool.co/careers", lever=["newtonschool"]),
    c("Crio.Do", [PM, BA], "https://www.crio.do/careers/", lever=["crio"]),
    c("GeeksforGeeks", [PM, BA], "https://www.geeksforgeeks.org/careers/", non_api=True),
    c("HackerRank", [PM, BA], "https://www.hackerrank.com/careers", gh=["hackerrank"]),
    c("HackerEarth", [PM, BA], "https://www.hackerearth.com/careers/", workable=["hackerearth"]),
    c("Codility", [PM, BA], "https://www.codility.com/company/careers/", gh=["codility"]),
    c("Turing", [PM, BA], "https://www.turing.com/careers", gh=["turing"]),
    c("Andela", [PM, BA], "https://www.andela.com/careers", gh=["andela"]),
    c("Crossover", [PM, BA], "https://www.crossover.com/", non_api=True),
    c("Bain Capability Network", [BA, FIN, SC], "https://www.bain.com/careers/", non_api=True),
    c("BCG Knowledge Center", [BA, FIN, SC], "https://careers.bcg.com/", non_api=True),
    c("McKinsey Knowledge Center", [BA, FIN, SC], "https://www.mckinsey.com/careers", non_api=True),
    c("Alvarez & Marsal India", [BA, FIN, SC], "https://www.alvarezandmarsal.com/careers", wd_tenants=["alvarezandmarsal"], wd_wds=["wd1"], wd_boards=["External"]),
    c("FTI Consulting", [BA, FIN], "https://www.fticonsulting.com/careers", wd_tenants=["fticonsulting"], wd_wds=["wd1"], wd_boards=["External"]),
    c("Aon India", [BA, FIN], "https://jobs.aon.com/", wd_tenants=["aon"], wd_wds=["wd1"], wd_boards=["aon_external"]),
    c("Marsh McLennan India", [BA, FIN], "https://careers.marshmclennan.com/", wd_tenants=["mmc"], wd_wds=["wd1"], wd_boards=["global"]),
    c("Willis Towers Watson (WTW)", [BA, FIN], "https://careers.wtwco.com/", wd_tenants=["wtw"], wd_wds=["wd3"], wd_boards=["External"]),
    c("Mercer India", [BA, FIN], "https://careers.marshmclennan.com/", wd_tenants=["mmc"], wd_wds=["wd1"], wd_boards=["mercer"]),
    c("Protiviti India", [BA, FIN], "https://www.protiviti.com/in-en/careers", wd_tenants=["rhi"], wd_wds=["wd1"], wd_boards=["Protiviti"]),
    c("Grant Thornton India", [BA, FIN], "https://www.grantthornton.in/careers/", non_api=True),
    c("BDO India", [BA, FIN], "https://www.bdo.in/en-gb/careers", non_api=True),
    c("RSM India", [BA, FIN], "https://www.rsm.global/india/careers", non_api=True),
    c("Mazars India", [BA, FIN], "https://www.forvismazars.com/in/en/careers", non_api=True),
    c("Sutherland Global", [BA, SC], "https://jobs.sutherlandglobal.com/", sr=["Sutherland"]),
    c("Concentrix", [BA, SC], "https://jobs.concentrix.com/", wd_tenants=["concentrix"], wd_wds=["wd1"], wd_boards=["External"]),
    c("Teleperformance India", [BA, SC], "https://www.teleperformance.com/en-us/careers/", non_api=True),
    c("Firstsource", [BA, FIN], "https://www.firstsource.com/careers/", non_api=True),
    c("Mphasis", [BA, PM], "https://www.mphasis.com/home/corporate/careers.html", non_api=True),
    c("Persistent Systems", [PM, BA], "https://www.persistent.com/careers/", sr=["PersistentSystems"]),
    c("Coforge", [PM, BA], "https://www.coforge.com/careers", non_api=True),
    c("Birlasoft", [PM, BA], "https://www.birlasoft.com/careers", non_api=True),
    c("Zensar Technologies", [PM, BA], "https://www.zensar.com/careers", non_api=True),
    c("Cyient", [SC, BA], "https://www.cyient.com/careers", non_api=True),
    c("KPIT Technologies", [SC, BA], "https://www.kpit.com/careers/", non_api=True),
    c("Tata Elxsi", [PM, BA], "https://www.tataelxsi.com/careers", non_api=True),
    c("Happiest Minds", [PM, BA], "https://www.happiestminds.com/careers/", non_api=True),
    c("Sonata Software", [PM, BA], "https://www.sonata-software.com/careers", non_api=True),
]


def verify_company(entry: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """
    Verify a single company against its candidate ATS endpoints.
    Returns ("verified", record) or ("watchlist", record).
    """
    name = entry["name"]
    domains = entry["domain_focus"]
    careers_url = entry["careers_url"]

    if entry.get("non_api"):
        return (
            "watchlist",
            {
                "name": name,
                "careers_url": careers_url,
                "domain_focus": domains,
                "reason": "non-api-portal",
            },
        )

    # 1. Explicit ATS hints in priority order
    for slug in entry["gh"]:
        res = verify_greenhouse(slug)
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})

    for slug in entry["lever"]:
        res = verify_lever(slug)
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})

    for slug in entry["ashby"]:
        res = verify_ashby(slug)
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})

    for slug in entry["sr"]:
        res = verify_smartrecruiters(slug)
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})

    for slug in entry["workable"]:
        res = verify_workable(slug)
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})

    for slug in entry["recruitee"]:
        res = verify_recruitee(slug)
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})

    if entry["wd_tenants"]:
        res = verify_workday(entry["wd_tenants"], entry["wd_wds"], entry["wd_boards"])
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})

    # 2. Fallback slug probe on Greenhouse / Lever / Ashby / Workable / Recruitee / Breezy / Pinpoint
    base_slug = slugify(name)
    if base_slug:
        if base_slug not in entry["gh"]:
            res = verify_greenhouse(base_slug)
            if res:
                return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})
        if base_slug not in entry["lever"]:
            res = verify_lever(base_slug)
            if res:
                return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})
        if base_slug not in entry["ashby"]:
            res = verify_ashby(base_slug)
            if res:
                return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})
        if base_slug not in entry["workable"]:
            res = verify_workable(base_slug)
            if res:
                return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})
        if base_slug not in entry["recruitee"]:
            res = verify_recruitee(base_slug)
            if res:
                return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})
        res = verify_breezy(base_slug)
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})
        res = verify_pinpoint(base_slug)
        if res:
            return ("verified", {"name": name, **res, "domain_focus": domains, "verified_at": now_iso()})

    # 3. Fallback to manual watchlist
    return (
        "watchlist",
        {
            "name": name,
            "careers_url": careers_url,
            "domain_focus": domains,
            "reason": "non-api-portal",
        },
    )


def deduplicate_seeds(seeds: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Deduplicate seed companies by normalized lowercase name, preserving first occurrence."""
    seen: set[str] = set()
    unique: list[dict[str, Any]] = []
    for item in seeds:
        key = item["name"].strip().lower()
        if key not in seen:
            seen.add(key)
            unique.append(item)
    return unique


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    seeds = deduplicate_seeds(SEED_COMPANIES)
    print(f"Seeded {len(seeds)} unique companies. Starting concurrent ATS verification...")

    verified: list[dict[str, Any]] = []
    watchlist: list[dict[str, Any]] = []

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {pool.submit(verify_company, entry): entry["name"] for entry in seeds}
        done_count = 0
        total = len(futures)
        for fut in as_completed(futures):
            done_count += 1
            kind, record = fut.result()
            if kind == "verified":
                verified.append(record)
            else:
                watchlist.append(record)
            if done_count % 50 == 0 or done_count == total:
                print(f"Progress: {done_count}/{total} processed ({len(verified)} verified, {len(watchlist)} watchlist)")

    # Sort deterministically
    verified.sort(key=lambda r: (r["ats"], r["name"].lower()))
    watchlist.sort(key=lambda r: r["name"].lower())

    COMPANIES_OUT.write_text(json.dumps(verified, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    WATCHLIST_OUT.write_text(json.dumps(watchlist, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Summary table
    counts = {
        "greenhouse": 0,
        "lever": 0,
        "ashby": 0,
        "smartrecruiters": 0,
        "workday": 0,
        "workable": 0,
        "recruitee": 0,
        "breezy": 0,
        "pinpoint": 0,
    }
    for row in verified:
        ats = row["ats"]
        counts[ats] = counts.get(ats, 0) + 1

    print("\n" + "=" * 52)
    print(f"{'ATS Platform / Output':<32} | {'Verified Count':>15}")
    print("-" * 52)
    for platform in ("greenhouse", "lever", "ashby", "smartrecruiters", "workday", "workable", "recruitee", "breezy", "pinpoint"):
        print(f"{platform:<32} | {counts[platform]:>15}")
    print("-" * 52)
    print(f"{'Total Verified (companies.json)':<32} | {len(verified):>15}")
    print(f"{'Manual Watchlist':<32} | {len(watchlist):>15}")
    print(f"{'Total Companies Processed':<32} | {len(seeds):>15}")
    print("=" * 52)
    print(f"\nSaved verified companies to: {COMPANIES_OUT}")
    print(f"Saved manual watchlist to:  {WATCHLIST_OUT}")


if __name__ == "__main__":
    main()

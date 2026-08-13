import dns.resolver
import asyncio

# Bound every lookup. Without these a single unresponsive nameserver could hang
# the /verify request (and the executor thread) for a very long time.
DNS_TIMEOUT = 5.0
DNS_LIFETIME = 10.0

_resolver = dns.resolver.Resolver()
_resolver.timeout = DNS_TIMEOUT
_resolver.lifetime = DNS_LIFETIME


def _resolve(name: str, rdtype: str):
    """Run one lookup, returning the exception instead of raising (executor-safe)."""
    try:
        return _resolver.resolve(name, rdtype)
    except Exception as exc:
        return exc


def _txt_values(answers) -> list[str]:
    """Join the character-strings of each TXT record into one string apiece."""
    out = []
    for rdata in answers:
        try:
            out.append("".join(s.decode("utf-8", errors="replace") for s in rdata.strings))
        except Exception:
            out.append(str(rdata).strip('"'))
    return out


async def verify_domain_dns(domain_name: str) -> dict:
    result = {
        "mx": {"valid": False, "records": [], "error": None},
        "spf": {"valid": False, "records": [], "error": None},
        "dkim": {"valid": False, "records": [], "error": None},
        "dmarc": {"valid": False, "records": [], "error": None}
    }

    domain = domain_name.strip().lower()

    # Define helper for run_in_executor
    loop = asyncio.get_running_loop()

    # 1. Verify MX Records
    try:
        answers = await loop.run_in_executor(None, _resolve, domain, 'MX')
        if isinstance(answers, Exception):
            raise answers

        mx_recs = []
        for rdata in answers:
            exchange = str(rdata.exchange).rstrip('.')
            priority = rdata.preference
            mx_recs.append(f"{exchange} (Priority: {priority})")
        result["mx"]["records"] = mx_recs
        result["mx"]["valid"] = len(mx_recs) > 0
    except Exception as err:
        result["mx"]["error"] = getattr(err, "code", str(err))

    # 2. Verify SPF Record (TXT at domain root)
    try:
        answers = await loop.run_in_executor(None, _resolve, domain, 'TXT')
        if isinstance(answers, Exception):
            raise answers

        txt_recs = _txt_values(answers)
        result["spf"]["records"] = txt_recs


        # Look for v=spf1 TXT record
        spf_record = next((rec for rec in txt_recs if rec.lower().startswith("v=spf1")), None)
        if spf_record:
            result["spf"]["valid"] = True
    except Exception as err:
        result["spf"]["error"] = getattr(err, "code", str(err))

    # 3. Verify DKIM Record (TXT at mail._domainkey.domain)
    try:
        dkim_domain = f"mail._domainkey.{domain}"
        answers = await loop.run_in_executor(None, _resolve, dkim_domain, 'TXT')
        if isinstance(answers, Exception):
            raise answers

        dkim_recs = _txt_values(answers)
        result["dkim"]["records"] = dkim_recs

        dkim_record = next((rec for rec in dkim_recs if "v=dkim1" in rec.lower() or "p=" in rec.lower()), None)
        if dkim_record:
            result["dkim"]["valid"] = True
    except Exception as err:
        result["dkim"]["error"] = getattr(err, "code", str(err))

    # 4. Verify DMARC Record (TXT at _dmarc.domain)
    try:
        dmarc_domain = f"_dmarc.{domain}"
        answers = await loop.run_in_executor(None, _resolve, dmarc_domain, 'TXT')
        if isinstance(answers, Exception):
            raise answers

        dmarc_recs = _txt_values(answers)
        result["dmarc"]["records"] = dmarc_recs

        dmarc_record = next((rec for rec in dmarc_recs if rec.lower().startswith("v=dmarc1")), None)
        if dmarc_record:
            result["dmarc"]["valid"] = True
    except Exception as err:
        result["dmarc"]["error"] = getattr(err, "code", str(err))

    return result


def _normalize_txt(rec: str) -> str:
    return rec.strip().strip('"').strip()


def txt_token_matches(dns_status: dict, expected_token: str) -> bool:
    """Exact ownership TXT match (not substring in unrelated records)."""
    if not expected_token:
        return False
    token = expected_token.strip()
    txt_records = dns_status.get("spf", {}).get("records", [])
    for rec in txt_records:
        normalized = _normalize_txt(rec)
        if normalized == token:
            return True
    return False


def mx_points_to_server(dns_status: dict, expected_hosts: set[str]) -> bool:
    """True if any MX record points to an expected mail host."""
    if not dns_status.get("mx", {}).get("valid"):
        return False
    expected = {h.lower().rstrip(".") for h in expected_hosts if h}
    for rec in dns_status["mx"]["records"]:
        host = rec.split(" (Priority")[0].strip().lower().rstrip(".")
        if host in expected:
            return True
    return False


async def check_txt_verification(domain_name: str, expected_token: str | None = None) -> dict:
    """Live DNS lookup for domain ownership TXT token (+ full mail DNS status)."""
    domain = domain_name.strip().lower()
    dns_status = await verify_domain_dns(domain)
    txt_records = dns_status.get("spf", {}).get("records", [])

    matching = None
    if expected_token:
        matching = next(
            (rec for rec in txt_records if _normalize_txt(rec) == expected_token.strip()),
            None,
        )

    return {
        "domain": domain,
        "expected_txt_token": expected_token,
        "txt_token_found": bool(matching),
        "matching_txt_record": matching,
        "all_txt_records": txt_records,
        "txt_lookup_error": dns_status.get("spf", {}).get("error"),
        "dns": dns_status,
    }

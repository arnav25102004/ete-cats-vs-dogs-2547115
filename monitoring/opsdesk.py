import json, html, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

received = []
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))


class Desk(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        now = datetime.datetime.now(IST).strftime("%d %b %Y %H:%M:%S IST")
        for a in body.get("alerts", []):
            received.insert(0, (now, a["status"], a["labels"].get("alertname", ""),
                                a["labels"].get("severity", ""), a["annotations"].get("summary", "")))
            print(now, a["status"], a["labels"].get("alertname"), flush=True)
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        rows = "".join(
            "<tr class='%s'>%s</tr>" % (html.escape(r[1]), "".join("<td>%s</td>" % html.escape(c) for c in r))
            for r in received) or "<tr><td colspan=5>No alerts received yet</td></tr>"
        page = ("<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=10><title>Arnav's Ops Desk</title>"
                "<style>body{font-family:Segoe UI,sans-serif;margin:32px}table{border-collapse:collapse;width:100%%}"
                "td,th{border:1px solid #bbb;padding:8px 12px;text-align:left}.firing{background:#ffd9d9}.resolved{background:#d9f5d9}</style>"
                "<h1>Arnav's Ops Desk</h1><p>Arnav Narula, 2547115. Alerts received from Alertmanager, newest first.</p>"
                "<table><tr><th>Received</th><th>Status</th><th>Alert</th><th>Severity</th><th>Summary</th></tr>%s</table>") % rows
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(page.encode())


ThreadingHTTPServer(("", 8090), Desk).serve_forever()

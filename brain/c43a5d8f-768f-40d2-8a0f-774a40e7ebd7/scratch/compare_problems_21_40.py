import os
import re

temp_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\temp"
live_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\web\content\system-design\problems"

problems_map = {
    "21": ("21_Food_Delivery.md", "21-food-delivery"),
    "22": ("22_Ecommerce_Platform.md", "22-ecommerce-platform"),
    "23": ("23_Ticketing_System.md", "23-ticketing-system"),
    "24": ("24_Payment_Gateway.md", "24-payment-gateway"),
    "25": ("25_Dropbox_Google_Drive.md", "25-dropbox-google-drive"),
    "26": ("26_Pastebin.md", "26-pastebin"),
    "27": ("27_Distributed_Cache.md", "27-distributed-cache"),
    "28": ("28_Distributed_Job_Scheduler.md", "28-distributed-job-scheduler"),
    "29": ("29_Distributed_Lock_Manager.md", "29-distributed-lock-manager"),
    "30": ("30_Load_Balancer.md", "30-load-balancer"),
    "31": ("31_1_Distributed_Worker_Queue.md", "31-distributed-worker-queue"),
    "32": ("31_2_Distributed_Message_Broker.md", "32-distributed-message-broker"),
    "33": ("32_Distributed_Tracing.md", "33-distributed-tracing"),
    "34": ("33_Event_Sourcing_System.md", "34-event-sourcing-system"),
    "35": ("34_Live_Likes_Reactions.md", "35-live-likes-reactions"),
    "36": ("35_Live_Comments_System.md", "36-live-comments-system"),
    "37": ("36_OnCall_Escalation_System.md", "37-oncall-escalation-system"),
    "38": ("37_User_Analytics_Pipeline.md", "38-user-analytics-pipeline"),
    "39": ("38_Distributed_Metrics_Aggregation.md", "39-distributed-metrics-aggregation"),
    "40": ("39_Realtime_Dashboard_Metrics.md", "40-realtime-dashboard-metrics"),
}

def clean_ascii(text):
    # Keep only printable ASCII characters
    return "".join(c for c in text if 32 <= ord(c) <= 126)

print("=== DEEP VERIFICATION OF MISSING ASSETS (PROBLEMS 21-40) ===")

for num, (temp_file, live_folder) in sorted(problems_map.items()):
    temp_path = os.path.join(temp_dir, temp_file)
    content_path = os.path.join(live_dir, live_folder, "content.tsx")
    
    if not os.path.exists(temp_path) or not os.path.exists(content_path):
        print(f"\nProblem {num}: {live_folder} -> [FILES MISSING]")
        continue
        
    with open(temp_path, "r", encoding="utf-8") as f:
        md_text = f.read()
    with open(content_path, "r", encoding="utf-8") as f:
        tsx_text = f.read()
    
    # 1. Check SQL/NoSQL schemas
    sql_blocks = re.findall(r"```sql\n(.*?)\n```", md_text, re.DOTALL | re.IGNORECASE)
    
    missing_sql = []
    for block in sql_blocks:
        tbl_match = re.search(r"CREATE\s+(?:TABLE|TYPE|INDEX)\s+(\w+)", block, re.IGNORECASE)
        if tbl_match:
            tbl_name = tbl_match.group(1)
            if tbl_name.lower() not in tsx_text.lower():
                missing_sql.append(tbl_name)
                
    # 2. Check API endpoints
    api_endpoints = re.findall(r"(POST|GET|PUT|DELETE|PATCH)\s+(\/[a-zA-Z0-9_\-\/\{\}]+)", md_text)
    missing_api = []
    for method, path in api_endpoints:
        clean_path = path.lower().strip()
        if clean_path not in tsx_text.lower():
            missing_api.append(f"{method} {path}")
            
    # 3. Check for deep dive headings
    headings = re.findall(r"^###\s+(.*)$", md_text, re.MULTILINE)
    missing_headings = []
    for h in headings:
        h_clean = h.strip().replace("**", "").replace("`", "")
        if any(g in h_clean.lower() for g in ["sql", "table", "schema", "redis", "cache", "api", "flow", "general"]):
            continue
        search_term = re.sub(r"[^a-z0-9]", "", h_clean.lower())
        norm_tsx = re.sub(r"[^a-z0-9]", "", tsx_text.lower())
        if search_term not in norm_tsx:
            missing_headings.append(h_clean)
            
    ratio = len(tsx_text) / len(md_text) if len(md_text) > 0 else 0
    print(f"\nProblem {num}: {temp_file} -> {live_folder} | Ratio: {ratio:.2f}")
    if missing_sql:
        print(clean_ascii(f"  [MISSING] DB schemas: {', '.join(missing_sql)}"))
    else:
        print("  [OK] All DB schemas are present!")
        
    if missing_api:
        filtered_api = [a for a in set(missing_api) if len(a.split()[1]) > 5]
        if filtered_api:
            print(clean_ascii(f"  [MISSING] API Endpoints: {', '.join(filtered_api)}"))
        else:
            print("  [OK] All main API endpoints are present!")
    else:
        print("  [OK] All API endpoints are present!")
        
    if missing_headings:
        print(clean_ascii(f"  [MISSING] Topics/Deep Dives: {', '.join(missing_headings)}"))
    else:
        print("  [OK] All deep dive topics are present!")

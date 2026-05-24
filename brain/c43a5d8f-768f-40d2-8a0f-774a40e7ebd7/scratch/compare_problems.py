import os
import re

temp_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\temp"
live_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\web\content\system-design\problems"

problems_map = {
    "01": ("01_URL_Shortener.md", "01-url-shortener"),
    "02": ("02_API_Rate_Limiter.md", "02-api-rate-limiter"),
    "03": ("03_Key_Value_Store.md", "03-key-value-store"),
    "04": ("04_Unique_ID_Generator.md", "04-unique-id-generator"),
    "05": ("05_Notification_System.md", "05-notification-system"),
    "06": ("06_News_Feed_System.md", "06-news-feed-system"),
    "07": ("07_Real_Time_Chat.md", "07-real-time-chat"),
    "08": ("08_Twitter_Timeline.md", "08-twitter-timeline"),
    "09": ("09_Instagram.md", "09-instagram"),
    "10": ("10_Reddit_Discussion_Forum.md", "10-reddit-discussion-forum"),
}

print("=== DEEP VERIFICATION OF MISSING ASSETS (PROBLEMS 1-10) ===")

for num, (temp_file, live_folder) in sorted(problems_map.items()):
    temp_path = os.path.join(temp_dir, temp_file)
    content_path = os.path.join(live_dir, live_folder, "content.tsx")
    ascii_path = os.path.join(live_dir, live_folder, "ascii.ts")
    
    if not os.path.exists(temp_path) or not os.path.exists(content_path):
        print(f"Problem {num}: files missing")
        continue
        
    with open(temp_path, "r", encoding="utf-8") as f:
        md_text = f.read()
    with open(content_path, "r", encoding="utf-8") as f:
        tsx_text = f.read()
    
    # 1. Check SQL schemas
    sql_blocks = re.findall(r"```sql\n(.*?)\n```", md_text, re.DOTALL | re.IGNORECASE)
    missing_sql = []
    for block in sql_blocks:
        # Extract table name from CREATE TABLE name
        tbl_match = re.search(r"CREATE\s+TABLE\s+(\w+)", block, re.IGNORECASE)
        if tbl_match:
            tbl_name = tbl_match.group(1)
            if tbl_name.lower() not in tsx_text.lower():
                missing_sql.append(tbl_name)
    
    # 2. Check API endpoints
    # Endpoints are typically described like "POST /api/v1/urls" or similar
    api_endpoints = re.findall(r"(POST|GET|PUT|DELETE|PATCH)\s+(\/[a-zA-Z0-9_\-\/\{\}]+)", md_text)
    missing_api = []
    for method, path in api_endpoints:
        # Clean path e.g. /api/v1/urls
        clean_path = path.lower().strip()
        # Check if the path or part of it is in tsx_text
        if clean_path not in tsx_text.lower():
            missing_api.append(f"{method} {path}")
            
    # 3. Check for specific deep dive keywords (to see if whole sections are left out)
    # Let's extract H3 sections from Markdown
    headings = re.findall(r"^###\s+(.*)$", md_text, re.MULTILINE)
    missing_headings = []
    for h in headings:
        h_clean = h.strip().replace("**", "").replace("`", "")
        # ignore generic headings
        if any(g in h_clean.lower() for g in ["sql", "table", "schema", "redis", "cache", "api", "flow", "general"]):
            continue
        search_term = re.sub(r"[^a-z0-9]", "", h_clean.lower())
        norm_tsx = re.sub(r"[^a-z0-9]", "", tsx_text.lower())
        if search_term not in norm_tsx:
            missing_headings.append(h_clean)
            
    print(f"\nProblem {num}: {temp_file} -> {live_folder}")
    if missing_sql:
        print(f"  [MISSING] DB schemas: {', '.join(missing_sql)}")
    else:
        print("  [OK] All DB schemas are present!")
        
    if missing_api:
        # filter out duplicates and false positives like `/` or `/xK9b2`
        filtered_api = [a for a in set(missing_api) if len(a.split()[1]) > 5]
        if filtered_api:
            print(f"  [MISSING] API Endpoints: {', '.join(filtered_api)}")
        else:
            print("  [OK] All main API endpoints are present!")
    else:
        print("  [OK] All API endpoints are present!")
        
    if missing_headings:
        print(f"  [MISSING] Topics/Deep Dives: {', '.join(missing_headings)}")
    else:
        print("  [OK] All deep dive topics are present!")

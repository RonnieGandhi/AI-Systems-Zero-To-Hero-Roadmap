import os
import re

patterns_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\web\content\machine-coding\design-patterns"
files = [f for f in os.listdir(patterns_dir) if f.endswith(".ts") and f not in ["registry.ts", "abstractfactory.ts", "decorator.ts"]]

print(f"Found {len(files)} files to rework.")

for fname in files:
    fpath = os.path.join(patterns_dir, fname)
    with open(fpath, "r", encoding="utf-8") as f:
        file_content = f.read()

    # Extract title, summary, and content
    title_match = re.search(r'export const title\s*=\s*(["\'])(.*?)\1;', file_content, re.DOTALL)
    summary_match = re.search(r'export const summary\s*=\s*(["\'])(.*?)\1;', file_content, re.DOTALL)
    content_match = re.search(r'export const content\s*=\s*`# (.*?)\n(.*?)`;', file_content, re.DOTALL)

    if not title_match or not content_match:
        print(f"Skipping {fname} (could not parse title/content)")
        continue

    title = title_match.group(2)
    summary = summary_match.group(2) if summary_match else ""
    markdown_body = content_match.group(2)

    # 1. Remove the metadata table
    # Typically looks like:
    # | | |
    # |---|---|
    # | **Study time** | ... |
    # | **Interview weight** | ... |
    # | **Appears in** | ... |
    # Let's remove any table containing **Study time**
    lines = markdown_body.split("\n")
    cleaned_lines = []
    in_meta_table = False
    for line in lines:
        if "| | |" in line or "|---|---|" in line or "**Study time**" in line or "**Interview weight**" in line or "**Appears in**" in line:
            in_meta_table = True
            continue
        if in_meta_table:
            # Table usually ends with an empty line
            if not line.strip():
                in_meta_table = False
                continue
            # If we hit a new header, table ended
            if line.strip().startswith("#"):
                in_meta_table = False
            else:
                continue
        cleaned_lines.append(line)

    markdown_body = "\n".join(cleaned_lines)

    # 2. Remove "Why It Matters in Interviews" or "Why Interviewers Ask This" or "Why Interviewers Ask"
    # Find headers like ## Why It Matters in Interviews
    # We want to remove the section including its content up to the next ## header
    sections = re.split(r'(\n##\s+)', markdown_body)
    cleaned_sections = []
    skip_next = False
    
    # The first element is the text before the first ## header
    cleaned_sections.append(sections[0])
    
    i = 1
    while i < len(sections):
        header_marker = sections[i]
        section_body = sections[i+1]
        
        # Check if this header matches the interview reasons
        h_lower = section_body.lower()
        if "why it matters in interviews" in h_lower or "why interviewers ask" in h_lower or "why interviewer asks" in h_lower or "why to apply" in h_lower or "when to apply in a 45-minute interview" in h_lower:
            print(f"Removing interviewer section from {fname}")
        else:
            cleaned_sections.append(header_marker + section_body)
        
        i += 2

    markdown_body = "".join(cleaned_sections)

    # 3. Clean up and rename headers:
    # Renaming "## What Problem It Solves" or "## Core Idea" or "## The Problem" -> "## Core Concept"
    markdown_body = re.sub(r'##\s+(What Problem It Solves|Core Idea|The Problem|The Violation|The Fix|Core Concept)', '## Core Concept', markdown_body, flags=re.IGNORECASE)

    # 4. Extract Java code inside @tabs block
    # Looks like:
    # <!-- @tabs -->
    # // @java
    # [java code]
    # // @python or // @c++ or <!-- @endtabs -->
    tabs_match = re.search(r'<!-- @tabs -->(.*?)<!-- @endtabs -->', markdown_body, re.DOTALL)
    if tabs_match:
        tabs_content = tabs_match.group(1)
        java_match = re.search(r'//\s*@java\s*\n(.*?)(?=\n//\s*@python|\n//\s*@c\+\+|\n//\s*@cpp|$)', tabs_content, re.DOTALL)
        if java_match:
            java_code = java_match.group(1).strip()
            # Replace the entire <!-- @tabs --> block with a standard Java code block
            markdown_body = re.sub(
                r'<!-- @tabs -->.*?<!-- @endtabs -->',
                f'## Implementation\n\n```java\n{java_code}\n```',
                markdown_body,
                flags=re.DOTALL
            )
        else:
            print(f"Warning: Could not find @java inside tabs for {fname}")
    else:
        # If no tabs block, look for single Java code blocks and rename to ## Implementation
        pass

    # Ensure consistent header style
    # E.g., make sure we don't have duplicate Core Concepts if both The Violation and The Fix were mapped to it.
    # Let's clean up consecutive ## Core Concept headers
    markdown_body = re.sub(r'(## Core Concept\s*\n\s*)+', '## Core Concept\n\n', markdown_body)

    # Reconstruct the TS file
    new_summary = summary
    if not new_summary or new_summary == "| | |":
        new_summary = f"Walkthrough of the {title} design pattern."

    reconstructed = f'export const title = "{title}";\n'
    reconstructed += f'export const summary = "{new_summary}";\n'
    reconstructed += f'export const content = `# {title}\n\n'
    
    # Strip leading/trailing whitespaces and extra newlines in markdown_body
    markdown_body_stripped = markdown_body.strip()
    # Normalize double newlines and header separators
    # Ensure --- separator exists before Architectural Diagram if we want to add a placeholder or let the user review
    
    reconstructed += markdown_body_stripped + '\n`;\n'

    with open(fpath, "w", encoding="utf-8") as f:
        f.write(reconstructed)

print("Automated cleanup completed!")

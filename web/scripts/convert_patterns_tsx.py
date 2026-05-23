import os
import re

patterns_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\web\content\machine-coding\design-patterns"
files = [f for f in os.listdir(patterns_dir) if f.endswith(".ts") and f != "registry.ts"]

print(f"Found {len(files)} files to convert.")

def escape_raw_text(text):
    # Safe text replacement for JSX entities
    text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    text = text.replace("'", "&apos;").replace('"', "&quot;")
    text = text.replace("{", '{"{"}').replace("}", '{"}"}')
    return text

def parse_markdown_to_jsx(text):
    text = escape_raw_text(text)
    # Convert bold: **text** -> <strong>text</strong>
    text = re.sub(r'\*\*(.*?)\*\*', r'<strong>\1</strong>', text)
    # Convert inline code: `code` -> <code>code</code>
    text = re.sub(r'`(.*?)`', r'<code>\1</code>', text)
    return text

def format_block_as_jsx(block):
    block = block.strip()
    if not block:
        return ""
    
    # Handle list block
    if block.startswith("* ") or block.startswith("- "):
        lines = block.split("\n")
        li_elements = []
        for line in lines:
            line = line.strip()
            if line.startswith("* ") or line.startswith("- "):
                content = line[2:].strip()
                li_elements.append(f"            <li>{parse_markdown_to_jsx(content)}</li>")
            elif line:
                li_elements.append(f"            {parse_markdown_to_jsx(line)}")
        return "          <ul>\n" + "\n".join(li_elements) + "\n          </ul>"
    
    # Handle ordered list block
    if re.match(r'^\d+\.\s', block):
        lines = block.split("\n")
        li_elements = []
        for line in lines:
            line = line.strip()
            m = re.match(r'^\d+\.\s(.*)', line)
            if m:
                content = m.group(1).strip()
                li_elements.append(f"            <li>{parse_markdown_to_jsx(content)}</li>")
            elif line:
                li_elements.append(f"            {parse_markdown_to_jsx(line)}")
        return "          <ol>\n" + "\n".join(li_elements) + "\n          </ol>"

    # Handle paragraph block
    return f"          <p>{parse_markdown_to_jsx(block)}</p>"

def parse_section_content_with_code_blocks(content):
    # Splits the content by raw code blocks to preserve them as single blocks
    pattern = r'(```\w*\n.*?```)'
    parts = re.split(pattern, content, flags=re.DOTALL)
    
    formatted_parts = []
    for part in parts:
        part = part.strip()
        if not part:
            continue
        if part.startswith("```"):
            lang_match = re.match(r'^```(\w*)\n(.*?)```$', part, re.DOTALL)
            if lang_match:
                lang = lang_match.group(1)
                code = lang_match.group(2).strip()
                code_escaped = code.replace("`", "\\`").replace("${", "\\${")
                formatted_parts.append(f"""          <pre className="p-4 rounded bg-[#0c1017] text-[#e2e8f0] overflow-x-auto my-4 font-mono text-sm leading-relaxed">
            <code>{{`{code_escaped}`}}</code>
          </pre>""")
            else:
                formatted_parts.append(format_block_as_jsx(part))
        else:
            # Non-code block text can be split by double newlines safely
            blocks = re.split(r'\n\s*\n', part)
            for b in blocks:
                formatted = format_block_as_jsx(b)
                if formatted:
                    formatted_parts.append(formatted)
                    
    return "\n".join(formatted_parts)

def convert_markdown_body_to_jsx_sections(markdown_body, slug):
    # Normalize line endings
    markdown_body = markdown_body.replace("\r\n", "\n")
    
    # Extract Java code block from tabs if it exists
    java_code = ""
    tabs_match = re.search(r'<!--\s*@tabs\s*-->(.*?)<!--\s*@endtabs\s*-->', markdown_body, re.DOTALL)
    if tabs_match:
        tabs_content = tabs_match.group(1)
        java_match = re.search(r'//\s*@java\s*\n(.*?)(?=\n//\s*@(python|c\+\+|cpp|csharp|go|typescript|javascript)|$)', tabs_content, re.DOTALL)
        if java_match:
            java_code = java_match.group(1).strip()
        else:
            # Fallback if no explicit @java tab but raw code block
            fallback_match = re.search(r'```java\n(.*?)```', tabs_content, re.DOTALL)
            if fallback_match:
                java_code = fallback_match.group(1).strip()
                
        # Remove the tabs block from markdown body
        markdown_body = re.sub(r'<!--\s*@tabs\s*-->.*?<!--\s*@endtabs\s*-->', '', markdown_body, flags=re.DOTALL)

    # 1. Clean the markdown body: remove metadata table
    lines = markdown_body.split("\n")
    cleaned_lines = []
    in_meta_table = False
    for line in lines:
        if "| | |" in line or "|---|---|" in line or "**Study time**" in line or "**Interview weight**" in line or "**Appears in**" in line:
            in_meta_table = True
            continue
        if in_meta_table:
            if not line.strip():
                in_meta_table = False
                continue
            if line.strip().startswith("#"):
                in_meta_table = False
            else:
                continue
        # Remove empty horizontal rule separators
        if line.strip() == "---":
            continue
        cleaned_lines.append(line)
    
    markdown_body = "\n".join(cleaned_lines)

    # 2. Clean the markdown body: remove interview details section
    sections_split = re.split(r'(\n##\s+)', "\n" + markdown_body)
    cleaned_sections = []
    
    # First section is preamble
    cleaned_sections.append(sections_split[0])
    
    i = 1
    while i < len(sections_split):
        header_marker = sections_split[i]
        section_body = sections_split[i+1]
        
        h_lower = section_body.lower()
        if "why it matters in interviews" in h_lower or "why interviewers ask" in h_lower or "why interviewer asks" in h_lower or "why to apply" in h_lower or "when to apply in a 45-minute" in h_lower:
            pass # skip
        else:
            cleaned_sections.append(header_marker + section_body)
        i += 2
        
    markdown_body = "".join(cleaned_sections).strip()

    # Split by headers
    raw_sections = re.split(r'\n##\s+', "\n" + markdown_body)
    
    jsx_sections = []
    
    for sec in raw_sections[1:]:
        sec = sec.strip()
        if not sec:
            continue
        lines = sec.split("\n")
        header = lines[0].strip()
        content = "\n".join(lines[1:]).strip()
        
        header_lower = header.lower()
        
        # Determine standard SectionType
        if "concept" in header_lower or "core idea" in header_lower or "what problem" in header_lower or "the violation" in header_lower or "the fix" in header_lower or "significance" in header_lower or "the problem" in header_lower:
            sec_type = "requirements-scope"
            icon = "✦"
        elif "diagram" in header_lower or "architecture" in header_lower:
            sec_type = "class-diagram"
            icon = "◫"
        elif "implementation" in header_lower or "code" in header_lower or "pattern" in header_lower:
            sec_type = "code-blueprint"
            icon = "💻"
        elif "vs" in header_lower or "comparison" in header_lower or "trade-off" in header_lower or "tradeoff" in header_lower or "inheritance" in header_lower or "traps" in header_lower:
            sec_type = "trade-offs"
            icon = "⚖"
        elif "appears" in header_lower or "real-world" in header_lower or "example" in header_lower or "where" in header_lower:
            sec_type = "additional-considerations"
            icon = "🧩"
        elif "revision" in header_lower or "card" in header_lower:
            sec_type = "fault-tolerance"
            icon = "⚡"
        else:
            sec_type = "additional-considerations"
            icon = "✦"
            
        # Parse content based on type
        if sec_type == "class-diagram":
            # Extract ASCII diagram
            diagram_match = re.search(r'```text\n(.*?)```', content, re.DOTALL)
            if not diagram_match:
                diagram_match = re.search(r'```\n(.*?)```', content, re.DOTALL)
            
            diagram = diagram_match.group(1).strip() if diagram_match else content.strip("`").strip()
            diagram_escaped = diagram.replace("`", "\\`").replace("${", "\\${")
            
            jsx_content = "        <div className=\"stack-md\">\n          <AsciiDiagram diagram={`" + diagram_escaped + "`} />\n        </div>"
            
        elif sec_type == "code-blueprint":
            # If java_code is already extracted, use it!
            if java_code:
                code_to_use = java_code
            else:
                # Fallback to local java code block
                java_match = re.search(r'```java\n(.*?)```', content, re.DOTALL)
                code_to_use = java_match.group(1).strip() if java_match else content.strip("`").strip()
                java_code = code_to_use # set it for top level
                
            jsx_content = """        <div className="stack-md">
          <CodeTabs java={javaCode} />
        </div>"""
            
        elif sec_type == "trade-offs" and ("|" in content):
            # Parse markdown table
            table_lines = [l.strip() for l in content.split("\n") if l.strip()]
            headers = []
            rows = []
            
            for line in table_lines:
                if line.startswith("|"):
                    parts = [p.strip() for p in line.split("|")[1:-1]]
                    if not headers:
                        # Normalize headers to have at least a fallback
                        headers = [h if h else "Aspect" for h in parts]
                    elif parts[0].startswith("---") or parts[0].startswith(":-"):
                        continue
                    else:
                        row_dict = {}
                        for h, p in zip(headers, parts):
                            row_dict[h] = p
                        rows.append(row_dict)
            
            # Format row strings
            rows_str_list = []
            for row in rows:
                row_items = []
                for h in headers:
                    val = row.get(h, "")
                    val_escaped = val.replace('"', '\\"')
                    row_items.append(f'                "{h}": "{val_escaped}"')
                rows_str_list.append("              {\n" + ",\n".join(row_items) + "\n              }")
            
            headers_str = ", ".join([f'"{h}"' for h in headers])
            rows_str = ",\n".join(rows_str_list)
            
            jsx_content = "        <div className=\"stack-md\">\n          <ContentTable\n            headers={[" + headers_str + "]}\n            rows={[\n" + rows_str + "\n            ]}\n          />\n        </div>"
            
        else:
            # Paragraphs/Lists content with safe nested code block handling
            jsx_content = "        <div className=\"stack-md\">\n" + parse_section_content_with_code_blocks(content) + "\n        </div>"
            
        jsx_sections.append(f"""    {{
      type: "{sec_type}",
      title: "{header}",
      icon: "{icon}",
      content: (
{jsx_content}
      ),
    }}""")
        
    return java_code, ",\n".join(jsx_sections)

# Template using standard string replacements to avoid ANY f-string brackets errors
template = """import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "__TITLE__";
export const summary = "__SUMMARY__";

const javaCode = `// ─── JAVA CLEAN IMPLEMENTATION ──────────────────────────────────────────────
__JAVA_CODE__`;

export const content: ProblemContent = {
  slug: "__SLUG__",
  title: "__TITLE__",
  order: 1,
  sections: [
__SECTIONS__
  ],
};
"""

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
    summary = summary_match.group(2) if summary_match else f"Walkthrough of the {title} design pattern."
    if summary == "| | |" or summary == "| | | ":
        summary = f"Walkthrough of the {title} design pattern."
    markdown_body = content_match.group(2)
    
    slug = os.path.splitext(fname)[0]
    
    # Parse and generate sections
    java_code, sections_jsx = convert_markdown_body_to_jsx_sections(markdown_body, slug)
    
    # Format Java code string with template quotes
    java_code_escaped = java_code.replace("`", "\\`").replace("${", "\\${")
    
    # Replace templates
    output_content = template
    output_content = output_content.replace("__TITLE__", title)
    output_content = output_content.replace("__SUMMARY__", summary)
    output_content = output_content.replace("__JAVA_CODE__", java_code_escaped)
    output_content = output_content.replace("__SLUG__", slug)
    output_content = output_content.replace("__SECTIONS__", sections_jsx)

    # Write out as .tsx file
    new_fpath = os.path.join(patterns_dir, slug + ".tsx")
    with open(new_fpath, "w", encoding="utf-8") as f:
        f.write(output_content)
        
    print(f"Successfully converted {fname} -> {slug}.tsx")
    
    # Delete the old .ts file
    os.remove(fpath)
    print(f"Removed old file {fname}")

print("All design-pattern files converted to .tsx!")

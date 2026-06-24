import os
import re
import difflib
import sys

# Configure standard output to use UTF-8 to prevent Windows cp1252 encoding errors
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

temp_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\temp"
live_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\web\content\system-design\problems"

# 1. Tokenize a string for matching
def get_tokens(name):
    # Remove digits, extensions, and replace delimiters with space
    name_clean = re.sub(r"^\d+[-_]?", "", name.lower())
    name_clean = name_clean.replace(".md", "").replace("-", " ").replace("_", " ")
    return set(w.strip() for w in name_clean.split() if w.strip())

# Build name-based mapping
md_files = [f for f in os.listdir(temp_dir) if f.endswith(".md")]
md_map = {} # Maps live_folder name -> md_filename

for folder in os.listdir(live_dir):
    if not os.path.isdir(os.path.join(live_dir, folder)):
        continue
    folder_tokens = get_tokens(folder)
    if not folder_tokens:
        continue
        
    best_match = None
    best_score = 0.0
    
    for md_file in md_files:
        md_tokens = get_tokens(md_file)
        if not md_tokens:
            continue
        # Jaccard similarity or intersection ratio
        intersection = folder_tokens.intersection(md_tokens)
        union = folder_tokens.union(md_tokens)
        score = len(intersection) / len(union) if union else 0.0
        
        if score > best_score:
            best_score = score
            best_match = md_file
            
    if best_match and best_score > 0.4:
        md_map[folder] = best_match

print(f"Mapped {len(md_map)} folder associations fuzzy-matching names.")
for folder, md_file in sorted(md_map.items())[:10]:
    print(f"  {folder} -> {md_file}")

def clean_signature(text):
    # Remove HTML tags
    text = re.sub(r"<[^>]+>", " ", text)
    # Remove JSX brackets/braces/quotes
    text = re.sub(r"[{}\"'`<>(),;:\-=\+/*\t\r\n]", " ", text)
    # Normalize spaces
    words = [w.lower().strip() for w in text.split() if w.strip()]
    return " ".join(words)

def align_and_fix(tsx_path, md_path):
    with open(tsx_path, "r", encoding="utf-8") as f:
        tsx_lines = f.readlines()
        
    with open(md_path, "r", encoding="utf-8") as f:
        md_text = f.read()
        
    md_lines = md_text.splitlines()
    md_signatures = [(clean_signature(line), line) for line in md_lines if clean_signature(line)]
    
    modified = False
    new_tsx_lines = []
    
    for i, line in enumerate(tsx_lines):
        if "?" not in line:
            new_tsx_lines.append(line)
            continue
            
        # Strip TSX code elements to see if it's a corrupted character in text/comments
        sig = clean_signature(line)
        if not sig:
            new_tsx_lines.append(line)
            continue
            
        # Find best matching line in MD based on signatures
        best_match = None
        best_score = 0.0
        
        for md_sig, md_line in md_signatures:
            # Quick substring or ratio comparison
            ratio = difflib.SequenceMatcher(None, sig, md_sig).ratio()
            if ratio > best_score and ratio > 0.65:
                best_score = ratio
                best_match = md_line
                
        if best_match:
            updated_line = line
            
            # Case 1: MD has right arrow '→' and TSX has '?' or '??'
            if "→" in best_match:
                if " ? " in updated_line:
                    updated_line = updated_line.replace(" ? ", " → ")
                elif " →" not in updated_line and "?" in updated_line:
                    updated_line = re.sub(r"(\w)\s*\?\s*(\w)", r"\1 → \2", updated_line)
                    updated_line = re.sub(r"(\w)\s*\?\?\s*(\w)", r"\1 → \2", updated_line)
                    
            # Case 2: MD has checkmark '✓' or cross '✗' at the start or inside
            if "✓" in best_match or "✗" in best_match:
                m_bullet = re.search(r"(\s*)\?\s+(\w)", updated_line)
                if m_bullet:
                    indent, word = m_bullet.groups()
                    m_md_bullet = re.search(r"([✓✗])\s+" + re.escape(word), best_match, re.IGNORECASE)
                    if m_md_bullet:
                        correct_symbol = m_md_bullet.group(1)
                        updated_line = updated_line.replace(f"? {word}", f"{correct_symbol} {word}", 1)
                        updated_line = updated_line.replace(f"?  {word}", f"{correct_symbol} {word}", 1)
                    else:
                        if "✓" in best_match and "✗" not in best_match:
                            updated_line = updated_line.replace("? ", "✓ ", 1)
                        elif "✗" in best_match and "✓" not in best_match:
                            updated_line = updated_line.replace("? ", "✗ ", 1)
                            
            # Case 3: Read receipts double checkmarks '✓✓'
            if "✓✓" in best_match or "✓" in best_match:
                if "??" in updated_line:
                    updated_line = updated_line.replace("??", "✓✓")
                elif "delivered ?" in updated_line.lower():
                    updated_line = updated_line.replace("delivered ?", "delivered ✓✓")
                elif "blue ?" in updated_line.lower():
                    updated_line = updated_line.replace("blue ?", "blue ✓✓")
            
            if updated_line != line:
                try:
                    print(f"  Fixed line {i+1}:")
                    print(f"    Old: {line.strip()}")
                    print(f"    New: {updated_line.strip()}")
                    print(f"    MD Ref: {best_match.strip()}")
                except Exception:
                    pass
                line = updated_line
                modified = True
                
        new_tsx_lines.append(line)
        
    if modified:
        with open(tsx_path, "w", encoding="utf-8") as f:
            f.writelines(new_tsx_lines)
        return True
    return False

# 2. Iterate through all problems and apply fixing
fixed_count = 0
for folder in sorted(os.listdir(live_dir)):
    if folder not in md_map:
        continue
        
    md_file = md_map[folder]
    md_path = os.path.join(temp_dir, md_file)
    
    # Check both content.tsx and ascii.ts/tsx
    for filename in ["content.tsx", "ascii.ts", "ascii.tsx"]:
        file_path = os.path.join(live_dir, folder, filename)
        if os.path.exists(file_path):
            print(f"Analyzing {folder}/{filename} ...")
            if align_and_fix(file_path, md_path):
                fixed_count += 1

print(f"\nDone! Successfully fixed {fixed_count} files.")

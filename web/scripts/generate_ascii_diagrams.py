import os
import re
import glob

def parse_java_classes_and_fields(java_code):
    classes = {}
    
    # 1. Regex to find all class, interface, and enum declarations
    # Matches class ClassName, abstract class ClassName, interface ClassName, enum ClassName
    class_decl_pattern = r'(?:public\s+)?(?:abstract\s+)?(class|interface|enum)\s+(\w+)(?:\s+extends\s+(\w+))?(?:\s+implements\s+([\w,\s]+))?\s*\{'
    
    # Find all class declarations
    body_matches = list(re.finditer(class_decl_pattern, java_code))
    
    for i, match in enumerate(body_matches):
        c_type = match.group(1) # class, interface, or enum
        class_name = match.group(2)
        parent = match.group(3)
        interfaces = match.group(4)
        
        # Determine the start and end of class body
        start_idx = match.end()
        end_idx = body_matches[i+1].start() if i + 1 < len(body_matches) else len(java_code)
        class_body = java_code[start_idx:end_idx]
        
        # Clean up interfaces list
        interfaces_list = [it.strip() for it in interfaces.split(',')] if interfaces else []
        
        # 2. Extract fields in class body
        # Standard private/protected fields: "private final Type fieldName;" or "private Type name;"
        fields = []
        field_pattern = r'(?:private|protected|public)\s+(?:final\s+|volatile\s+|static\s+)?([\w<>\s,\[\]\?]+?)\s+(\w+)\s*(?:;|=)'
        for f_match in re.finditer(field_pattern, class_body):
            field_type = f_match.group(1).strip()
            field_name = f_match.group(2).strip()
            # Skip common generic self instances or loggers
            if "logger" in field_name.lower() or "instance" in field_name.lower() or "serialversion" in field_name.lower():
                continue
            fields.append((field_name, field_type))
            
        classes[class_name] = {
            'type': c_type,
            'parent': parent,
            'interfaces': interfaces_list,
            'fields': fields,
            'subclasses': []
        }
        
    # Populate subclasses relations
    for name, info in classes.items():
        p = info['parent']
        if p and p in classes:
            classes[p]['subclasses'].append(name)
        for interface in info['interfaces']:
            if interface in classes:
                classes[interface]['subclasses'].append(name)
                
    return classes

def parse_existing_relations(diagram_text):
    relations = []
    # Parse lines like: ParkingLot (1) ── owns ──> (Many) ParkingFloor
    pattern = r'(\w+)\s*(?:\((.*?)\))?\s*──\s*(.*?)\s*──>\s*(.*)'
    for line in diagram_text.split('\n'):
        line = line.strip()
        if not line or "---" in line or "Domain" in line or "Layout" in line or "Structure" in line or "====" in line:
            continue
        match = re.search(pattern, line)
        if match:
            src = match.group(1)
            src_card = match.group(2) or "1"
            verb = match.group(3)
            dest_part = match.group(4).strip()
            
            # Split dest_part by comma to support multiple destinations
            dests = dest_part.split(',')
            for d in dests:
                d = d.strip()
                dest_match = re.search(r'(?:\((.*?)\))?\s*(\w+)', d)
                if dest_match:
                    dest_card = dest_match.group(1) or "1"
                    dest_name = dest_match.group(2)
                    relations.append({
                        'src': src,
                        'src_card': src_card,
                        'verb': verb,
                        'dest_card': dest_card,
                        'dest': dest_name
                    })
    return relations

def build_box_ascii_diagram(classes, relations):
    # Determine which classes to actually render as boxes (core domain entities)
    rendered_classes = set()
    
    # Add classes that have actual fields parsed or have outgoing/incoming relations
    for name, info in classes.items():
        # Exclude Main class completely (driver/runner only)
        if name == 'Main':
            continue
        # Exclude enums from having their own class boxes (they are just simple value sets)
        if info['type'] == 'enum':
            continue
        # Exclude simple subclasses/strategy implementations that don't introduce new fields
        # (e.g. Car extending Vehicle, or FlexibleCancellationStrategy implementing CancellationStrategy)
        # as they are already cleanly listed under parent box relations
        if (info['parent'] or info['interfaces']) and not info['fields']:
            continue
        rendered_classes.add(name)
        
    # Also ensure any class in relations that is not Main or enum is included
    for rel in relations:
        src, dest = rel['src'], rel['dest']
        if src == 'Main' or dest == 'Main':
            continue
        if src in classes and classes[src]['type'] != 'enum':
            if not ((classes[src]['parent'] or classes[src]['interfaces']) and not classes[src]['fields']):
                rendered_classes.add(src)
        if dest in classes and classes[dest]['type'] != 'enum':
            if not ((classes[dest]['parent'] or classes[dest]['interfaces']) and not classes[dest]['fields']):
                rendered_classes.add(dest)
            
    # Order the classes to make sure orchestrators or classes with the most outgoing relationships are on top
    outgoing_count = {}
    for rel in relations:
        src = rel['src']
        if src != 'Main' and src in rendered_classes:
            outgoing_count[src] = outgoing_count.get(src, 0) + 1
        
    ordered_classes = sorted(list(rendered_classes), key=lambda c: (outgoing_count.get(c, 0), len(classes.get(c, {}).get('fields', []))), reverse=True)
    
    diagram_lines = []
    box_width = 54
    
    diagram_lines.append("Domain Class Diagram & Entity Relationships:")
    diagram_lines.append("=" * box_width)
    diagram_lines.append("")
    
    for c_name in ordered_classes:
        c_info = classes.get(c_name, {
            'type': 'class',
            'parent': None,
            'interfaces': [],
            'fields': [],
            'subclasses': []
        })
        
        # 1. Class Box Header
        padding = (box_width - len(c_name)) // 2
        centered_name = " " * padding + c_name + " " * (box_width - len(c_name) - padding)
        
        box_top = "  ┌" + "─" * box_width + "┐"
        box_header = "  │" + centered_name + "│"
        box_divider = "  ├" + "─" * box_width + "┤"
        
        # 2. Fields Inside the Box (show up to 10 fields to guarantee completeness)
        field_lines = []
        for f_name, f_type in c_info['fields'][:10]:
            line_text = f" - {f_name}: {f_type}"
            if len(line_text) > box_width - 2:
                line_text = line_text[:box_width - 5] + "..."
            padded_line = line_text + " " * (box_width - len(line_text))
            field_lines.append("  │" + padded_line + "│")
            
        if not field_lines:
            field_lines.append("  │" + " " * box_width + "│")
            
        box_bottom = "  └" + "─" * box_width + "┘"
        
        # Write Box to Diagram
        diagram_lines.append(box_top)
        diagram_lines.append(box_header)
        diagram_lines.append(box_divider)
        for f_line in field_lines:
            diagram_lines.append(f_line)
        diagram_lines.append(box_bottom)
        
        # 3. Generate Factually Correct Outgoing UML Relationships
        uml_relations = []
        
        # A. Inheritance/Interface relationships (is-a)
        parent = c_info.get('parent')
        if parent:
            uml_relations.append(f"[is-a] extends {parent}")
        for interface in c_info.get('interfaces', []):
            uml_relations.append(f"[is-a] implements {interface}")
        if c_info.get('subclasses'):
            subs_str = ", ".join(c_info['subclasses'][:4])
            uml_relations.append(f"[is-a] inherited by: {subs_str}")
            
        # B. Composition/Association relationships (has-a) from parsed relations list
        c_relations = [r for r in relations if r['src'] == c_name]
        for rel in c_relations:
            uml_relations.append(f"[has-a] {rel['src_card']} ── {rel['verb']} ──► ({rel['dest_card']}) {rel['dest']}")
            
        # 4. Render the UML relationships underneath the box
        if uml_relations:
            diagram_lines.append("   │")
            for idx, r_str in enumerate(uml_relations):
                connector = "   └──► " if idx == len(uml_relations) - 1 else "   ├──► "
                diagram_lines.append(connector + r_str)
                
        diagram_lines.append("") # Separate classes with an empty line
        
    return "\n" + "\n".join(diagram_lines) + "\n"

def process_file(file_path):
    print(f"Processing: {os.path.basename(file_path)}")
    with open(file_path, 'r', encoding='utf-8') as f:
        content = f.read()
        
    # 1. Extract javaCode block
    java_code_match = re.search(r'const javaCode = `(.*?)`;', content, re.DOTALL)
    if not java_code_match:
        # Fallback search
        java_code_match = re.search(r'code:\s*`// ─── EXAMPLE 1.*?\n(.*?)`', content, re.DOTALL)
        if not java_code_match:
            print("  Warning: No javaCode block found.")
            return False
            
    java_code = java_code_match.group(1)
    
    # 2. Parse classes and fields
    classes = parse_java_classes_and_fields(java_code)
    
    # 3. Locate AsciiDiagram block and parse existing relationship mappings
    diagram_block_match = re.search(r'<AsciiDiagram\s+diagram=\s*\{\s*`(.*?)`\s*\}\s*/?>', content, re.DOTALL)
    if not diagram_block_match:
        print("  Warning: No AsciiDiagram element found.")
        return False
        
    existing_diagram_text = diagram_block_match.group(1)
    
    # Parse relations
    relations = parse_existing_relations(existing_diagram_text)
    
    # 4. Generate box-drawn ASCII diagram
    new_diagram_text = build_box_ascii_diagram(classes, relations)
    if not new_diagram_text.strip():
        print("  Warning: Generated diagram is empty.")
        return False
        
    # Replace in file content
    replacement = f'<AsciiDiagram diagram={{\n            `{new_diagram_text}`\n          }} />'
    
    # Substitute
    updated_content = re.sub(
        r'<AsciiDiagram\s+diagram=\s*\{\s*`.*?`\s*\}\s*/?>',
        replacement,
        content,
        flags=re.DOTALL
    )
    
    with open(file_path, 'w', encoding='utf-8') as f:
        f.write(updated_content)
        
    print("  Success: AsciiDiagram updated successfully.")
    return True

def main():
    problems_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\web\content\machine-coding\problems"
    pattern = os.path.join(problems_dir, "*.tsx")
    files = glob.glob(pattern)
    
    success_count = 0
    total_count = len(files)
    
    print(f"Found {total_count} problem TSX files.")
    
    for f in files:
        # Avoid modifying metadata/registry files
        if "registry.tsx" in f or "registry.ts" in f or "metadata.ts" in f:
            continue
        try:
            if process_file(f):
                success_count += 1
        except Exception as e:
            print(f"  Error processing {os.path.basename(f)}: {str(e)}")
            
    print(f"\nCompleted! Successfully migrated {success_count}/{total_count} files.")

if __name__ == "__main__":
    main()

import React from "react";
import { parseMarkdownBold } from "../lib/react-parser";

// Simulated TSX node structure
const mockContent = (
  <div className="stack-md">
    <ol className="list-decimal">
      <li>Nodes operate in one of three states: **Leader**, **Follower**, or **Candidate**.</li>
    </ol>
  </div>
);

console.log("Original content child count:", React.Children.count(mockContent.props.children));

const parsed = parseMarkdownBold(mockContent) as React.ReactElement;
console.log("Parsed content type:", parsed.type);

// Let's recursively print the children and their types
function printTree(node: any, depth = 0) {
  const indent = "  ".repeat(depth);
  if (!node) return;
  
  if (typeof node === "string") {
    console.log(`${indent}String: "${node}"`);
    return;
  }
  
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<any>;
    console.log(`${indent}Element: <${typeof el.type === "string" ? el.type : "Component"}>`);
    if (el.props.children) {
      React.Children.forEach(el.props.children, child => printTree(child, depth + 1));
    }
    return;
  }
  
  if (Array.isArray(node)) {
    console.log(`${indent}Array:`);
    node.forEach(child => printTree(child, depth + 1));
    return;
  }
  
  console.log(`${indent}Unknown:`, typeof node);
}

console.log("\n--- Parsed Tree Structure ---");
printTree(parsed);

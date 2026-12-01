import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Interpreter Pattern";
export const summary = "The interpreter pattern models each rule of a small language as a class and evaluates a sentence by walking a tree of those classes. Reach for it when you must evaluate expressions such as boolean rules or spreadsheet formulas, and the grammar is small and stable enough that one class per rule stays readable.";

export const content: ProblemContent = {
  slug: "interpreter",
  title: "Interpreter Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Some programs must evaluate sentences written in a small language, such as the formula <code>=A1+B1</code> in a spreadsheet or the rule <code>x AND true</code> in a rules engine. The interpreter pattern represents each grammar rule as a class with an <code>interpret</code> method. The client builds an abstract syntax tree (AST) out of those objects and evaluates it by calling <code>interpret</code> on the root.</p>
          <ContentTable
            headers={[ "Role", "Meaning", "Example from the boolean evaluator below" ]}
            rows={[
              { "Role": "**Abstract expression**", "Meaning": "The interface every node implements", "Example from the boolean evaluator below": "`Expression`" },
              { "Role": "**Terminal expression**", "Meaning": "A leaf that returns a value without children", "Example from the boolean evaluator below": "`Constant` and `Variable`" },
              { "Role": "**Non-terminal expression**", "Meaning": "A node that combines child expressions", "Example from the boolean evaluator below": "`And`" },
              { "Role": "**Context**", "Meaning": "The data the tree reads while it runs", "Example from the boolean evaluator below": "The map of variable values passed to `interpret`" }
            ]}
          />
          <p>The pattern fits small, stable grammars, because every new rule is a new class. For a large language such as SQL, a parser generator or a hand-written parser is a better tool. Because evaluation is a walk over a tree of node types, the same tree can also be processed by a <Link prefetch={false} href="/machine-coding/design-patterns/visitor" className="content-internal-link">Visitor</Link>, and a tree whose nodes are interchangeable parts is an application of the <Link prefetch={false} href="/machine-coding/design-patterns/composite" className="content-internal-link">Composite Pattern</Link>.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Interpreter Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Very few LLD problems need a language to evaluate, so only one problem in the set comes close, and it applies the idea loosely.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/56-excel-spreadsheet" className="content-internal-link">Excel / Spreadsheet Engine</Link> evaluates a tiny formula language in its <code>evaluateCell</code> method. A raw value is parsed as a number, and an input that starts with <code>=</code> is a formula that is either <code>SUM(A1:C5)</code> over a range or a plus-separated list of cell references and numbers such as <code>A1+B1+10</code>. It does this with string splitting inside one method, not with an expression class per rule, so it has the idea of the pattern without the class hierarchy. Rebuilding it with a node for numbers, references, sums and additions is a natural interview extension.</li>
          </ul>
          <p>The <Link prefetch={false} href="/machine-coding/problems/39-in-memory-db-sql" className="content-internal-link">In-Memory SQL Database</Link> looks similar but is not an interpreter. Its <code>select</code> method receives the WHERE clause as a predicate and the ORDER BY clause as a comparator, so it composes functions and never parses SQL text. A parser that turns a query string into those functions would be the interpreter layer.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A boolean logic evaluator resolving expressions like 'x AND true' at
// runtime.
//
// WHERE THE INTERPRETER FITS IN:
// Expression is the Abstract Expression. Constant and Variable are Terminal
// Expressions. And is a Non-Terminal Expression (combining nodes).
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

interface Expression {
    boolean interpret(Map<String, Boolean> context);
}

class Constant implements Expression {
    private final boolean value;
    public Constant(boolean value) { this.value = value; }
    public boolean interpret(Map<String, Boolean> context) { return value; }
}

class Variable implements Expression {
    private final String name;
    public Variable(String name) { this.name = name; }
    public boolean interpret(Map<String, Boolean> context) {
        return context.getOrDefault(name, false);
    }
}

class And implements Expression {
    private final Expression left;
    private final Expression right;
    public And(Expression left, Expression right) {
        this.left = left;
        this.right = right;
    }
    public boolean interpret(Map<String, Boolean> context) {
        return left.interpret(context) && right.interpret(context);
    }
}

public class Main {
    public static void main(String[] args) {
        // Expression: x AND true
        Expression expr = new And(new Variable("x"), new Constant(true));
        
        Map<String, Boolean> context = new HashMap<>();
        context.put("x", true);
        
        System.out.println("Result: " + expr.interpret(context)); // Output: true
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: MATH EXPRESSION EVALUATOR INTERPRETER ──────────────────────
// WHAT WE ARE IMPLEMENTING:
// The terminal nodes of an integer expression evaluator. Only a number
// literal is evaluated in the demo, and operators such as plus or times would
// be added as Non-Terminal Expressions.
//
// WHERE THE INTERPRETER FITS IN:
// Expression is the Abstract Expression interface. NumberExpression and
// VariableExpression are Terminal Expressions.
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

interface Expression { int interpret(Map<String, Integer> variables); }

class NumberExpression implements Expression {
    private final int number;
    public NumberExpression(int number) { this.number = number; }
    public int interpret(Map<String, Integer> vars) { return number; }
}

class VariableExpression implements Expression {
    private final String name;
    public VariableExpression(String name) { this.name = name; }
    public int interpret(Map<String, Integer> vars) {
        return vars.getOrDefault(name, 0);
    }
}

public class Main {
    public static void main(String[] args) {
        Expression num = new NumberExpression(42);
        Map<String, Integer> vars = new HashMap<>();
        System.out.println("Interpreted number: " + num.interpret(vars));
    }
}`
              }
            ]}
          />
        </div>
      ),
    }
  ],
};

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Interpreter Pattern";
export const summary = "Walkthrough of the Interpreter Pattern design pattern.";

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
          <p>Given a language/grammar, interpret sentences in that language. Each grammar rule is represented as a class. The client builds an abstract syntax tree (AST) and evaluates it.</p>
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
// ─── EXAMPLE 1: BOOLEAN ALGEBRA EXPRESSION EVALUATOR ────────────────────────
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
// A mathematical parser evaluating variables and constants in simple
// arithmetic subtrees.
//
// WHERE THE INTERPRETER FITS IN:
// Expression is the Abstract Expression interface. NumberExpression and
// VariableExpression represent Terminal Expressions.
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

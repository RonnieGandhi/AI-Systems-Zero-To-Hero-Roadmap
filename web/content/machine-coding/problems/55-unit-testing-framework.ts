export const title = "Unit Testing Framework";
export const summary = "Design a lightweight unit testing framework (JUnit-lite) supporting test discovery via annotations, setup/teardown lifecycle, assertions, and a result reporter.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Reflection, Annotation Logic";
export const content = `# Unit Testing Framework

## Problem statement

Design a lightweight unit testing framework (JUnit-lite) supporting test discovery via annotations, setup/teardown lifecycle, assertions, and a result reporter.

## Core entities

- \`@Test\`, \`@Before\`, \`@After\`, \`@BeforeAll\`, \`@AfterAll\` annotations
- \`TestRunner\` using reflection to discover annotated methods in a test class
- \`TestResult\` with status (PASS, FAIL, ERROR), test name, and failure message
- \`AssertionLibrary\` with \`assertEquals\`, \`assertTrue\`, \`assertThrows\`, etc.
- \`TestReporter\` printing structured pass/fail summary

## Key design decisions

- Discovery: scan class for methods annotated with \`@Test\` using \`getDeclaredMethods()\` + annotation check
- Lifecycle: invoke \`@Before\` before each test, \`@After\` after; \`@BeforeAll\` once before all
- Isolation: instantiate a new test class instance per \`@Test\` method to prevent state bleed

## Critical interview points

- Parameterized tests: \`@ParameterizedTest\` with \`@ValueSource\` — invoke same method N times with different args
- Exception testing: \`assertThrows(ExceptionType, executable)\` — wrap in try/catch, fail if no exception thrown
- Parallel execution: run independent test methods concurrently; thread-local instance per test

## Interview checklist

1. Discover \`@Test\` methods via reflection
2. Execute lifecycle: \`@BeforeAll\` → for each test: (\`@Before\` → \`@Test\` → \`@After\`) → \`@AfterAll\`
3. Catch assertion errors vs unexpected exceptions; record result
4. Implement core assertion methods
5. Output formatted pass/fail/error report with failure details`;

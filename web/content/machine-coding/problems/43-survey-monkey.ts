export const title = "Survey Monkey (Survey System)";
export const summary = "Design a survey platform supporting dynamic form creation with diverse question types, conditional logic (skip-logic), response collection, and result aggregation.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "Dynamic Form Modeling";
export const content = `# Survey Monkey (Survey System)

## Problem statement

Design a survey platform supporting dynamic form creation with diverse question types, conditional logic (skip-logic), response collection, and result aggregation.

## Core entities

- \`Survey\` with ordered \`Question\` list and \`SurveyStatus\`
- \`Question\` subclasses: \`SingleChoiceQuestion\`, \`MultiChoiceQuestion\`, \`ScaleQuestion\`, \`TextQuestion\`
- \`SkipLogic\` rule: if answer to question Q equals value V → jump to question N
- \`Response\` per survey submission with per-question answers
- \`ResultAggregator\` computing distributions per question type

## Key design decisions

- **Composite** for question types: uniform \`Question.accept(ResponseVisitor)\` interface
- Skip logic stored per question as \`List<SkipRule>\` — evaluated at response submission to validate path
- Aggregation per type: choice questions → frequency map; scale → mean/median; text → raw list

## Critical interview points

- Conditional path: response must follow exactly one valid path through skip-logic — validate on submit
- Template surveys: re-use survey structure by cloning and detaching from original responses
- Analytics: funnel analysis — which question causes most survey abandonment?

## Interview checklist

1. Model polymorphic \`Question\` hierarchy
2. Implement skip-logic evaluation during response collection
3. Validate response path consistency on submit
4. Aggregate results per question type
5. Discuss real-time result updates using observer after each submission`;

export const title = "Task Planner (Jira-lite)";
export const summary = "Design a task management system supporting projects, sprints, tasks with status transitions, assignee management, and basic reporting.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "Factory, Sprint Management";
export const content = `# Task Planner (Jira-lite)

## Problem statement

Design a task management system supporting projects, sprints, tasks with status transitions, assignee management, and basic reporting.

## Core entities

- \`Project\` → \`Sprint\` → \`Task\`
- \`Task\` with \`TaskStatus\` (TODO, IN_PROGRESS, REVIEW, DONE), assignee, priority, labels
- \`TaskFactory\` creating typed tasks (Bug, Feature, Story, Epic)
- \`SprintService\` managing sprint lifecycle and velocity tracking

## Key design decisions

- **Factory** creates typed task with default fields per type (Bug defaults to HIGH priority)
- \`TaskStatus\` state machine: define allowed transitions to prevent invalid moves
- Sprint capacity tracked via story-point sum — warn when over-allocated

## Critical interview points

- Task ordering: priority queue within sprint backlog with manual override
- Sub-tasks: tasks can have parent task reference — tree structure, not Composite (avoid deep recursion)
- Concurrent status updates: two team members updating same task — last-write-wins or optimistic lock

## Interview checklist

1. Model Project → Sprint → Task hierarchy
2. Implement task status state machine with allowed transitions
3. Add factory for task types
4. Track sprint velocity and capacity
5. Show basic reporting: tasks by status, overdue tasks`;

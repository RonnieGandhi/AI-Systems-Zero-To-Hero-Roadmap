export const title = "Smart Home System";
export const summary = "Design a smart home controller supporting multiple device types (lights, thermostat, lock, TV), remote commands, scene presets, scheduling, and voice-command mapping.";
export const category = "IoT";
export const difficulty = 3;
export const keyFocus = "Command Pattern (Remote Control)";
export const content = `# Smart Home System

## Problem statement

Design a smart home controller supporting multiple device types (lights, thermostat, lock, TV), remote commands, scene presets, scheduling, and voice-command mapping.

## Core entities

- \`SmartDevice\` interface: \`on()\`, \`off()\`, \`getStatus()\`
- Device implementations: \`SmartLight\` (brightness, color), \`Thermostat\` (temp), \`SmartLock\` (locked/unlocked), \`SmartTV\`
- \`Command\` interface: \`execute()\`, \`undo()\` — wraps a device operation
- \`RemoteControl\` with slot-to-command mapping and undo history stack
- \`Scene\` as a \`MacroCommand\` (list of commands executed together)
- \`Scheduler\` triggering commands at configured times

## Key design decisions

- **Command pattern**: encapsulates device actions, enabling undo, logging, and scheduling
- \`Scene\` composes multiple commands — "Good Night" scene = lock doors + dim lights + lower thermostat
- Voice command maps text to a registered \`Command\` instance via \`Map<String, Command>\`

## Critical interview points

- Undo stack: only last N commands kept to bound memory
- Device unavailability: command execution may fail (device offline) — return \`CommandResult\` enum
- Security: lock commands require authentication; must not be accessible from unauthenticated voice input

## Interview checklist

1. Define \`Command\` interface with execute/undo
2. Implement device-specific command classes
3. Implement \`RemoteControl\` with undo stack
4. Implement \`Scene\` as a composite command
5. Add scheduler triggering commands at specified times`;

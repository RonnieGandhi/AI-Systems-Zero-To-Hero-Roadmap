import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Command Pattern";
export const summary = "Walkthrough of the Command Pattern design pattern.";

export const content: ProblemContent = {
  slug: "command",
  title: "Command Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Encapsulate a request as an object. This lets you parameterize clients with different requests, queue or log requests, and support undoable operations.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Command Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Problem", "Command", "Queues or Undo?" ]}
            rows={[
            {
              "Problem": "**Job Scheduler** (#32)",
              "Command": "ScheduleJob, CancelJob",
              "Queues or Undo?": "Queue (execute later)"
            },
            {
              "Problem": "**Elevator** (#3)",
              "Command": "GoToFloor, OpenDoor, CloseDoor",
              "Queues or Undo?": "Queue (internal request queue)"
            },
            {
              "Problem": "**Remote Control** (general)",
              "Command": "TurnOn, TurnOff, VolumeUp",
              "Queues or Undo?": "Undo (last action)"
            },
            {
              "Problem": "**Text Editor** / **Excel** (#56)",
              "Command": "InsertText, DeleteText, FormatCell",
              "Queues or Undo?": "Undo/Redo stack"
            },
            {
              "Problem": "**Chess** (#14)",
              "Command": "MovePiece, Castle, Promote",
              "Queues or Undo?": "Undo (takeback move)"
            }
            ]}
          />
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
// A text editing canvas providing complete copy, paste, and multi-level
// action undo/redo tracking.
//
// WHERE THE COMMAND FITS IN:
// Command is the Command interface declaring execute(). CopyCommand is a
// Concrete Command. Editor represents the Receiver. CommandInvoker triggers
// actions.
// ────────────────────────────────────────────────────────────────────────────
import java.util.ArrayDeque;
import java.util.Deque;

// --- Command interface ---
interface Command {
    void execute();
    void undo();
}

// --- Receiver ---
class TextEditor {
    private final StringBuilder content = new StringBuilder();

    public void append(String text) { content.append(text); }
    public void deleteLast(int length) {
        int start = Math.max(0, content.length() - length);
        content.delete(start, content.length());
    }
    public String getContent() { return content.toString(); }
}

// --- Concrete commands ---
class AppendCommand implements Command {
    private final TextEditor editor;
    private final String text;

    public AppendCommand(TextEditor editor, String text) {
        this.editor = editor;
        this.text = text;
    }

    public void execute() {
        editor.append(text);
    }

    public void undo() {
        editor.deleteLast(text.length());
    }
}

// --- Invoker (with undo stack) ---
class CommandHistory {
    private final Deque<Command> history = new ArrayDeque<>();
    private final Deque<Command> redoStack = new ArrayDeque<>();

    public void execute(Command cmd) {
        cmd.execute();
        history.push(cmd);
        redoStack.clear();
    }

    public void undo() {
        if (!history.isEmpty()) {
            Command cmd = history.pop();
            cmd.undo();
            redoStack.push(cmd);
        }
    }

    public void redo() {
        if (!redoStack.isEmpty()) {
            Command cmd = redoStack.pop();
            cmd.execute();
            history.push(cmd);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        TextEditor editor = new TextEditor();
        CommandHistory history = new CommandHistory();

        history.execute(new AppendCommand(editor, "Hello "));
        history.execute(new AppendCommand(editor, "World!"));

        System.out.println("After: " + editor.getContent());  // Hello World!

        history.undo();
        System.out.println("After undo: " + editor.getContent());  // Hello

        history.redo();
        System.out.println("After redo: " + editor.getContent());  // Hello World!
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: HOME AUTOMATION COMMAND ───────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A smart-home universal remote executing physical activities across
// appliance nodes.
//
// WHERE THE COMMAND FITS IN:
// Command is the interface contract. LightOnCommand is a Concrete Command.
// SmartRemote acts as the Invoker triggering commands.
// ────────────────────────────────────────────────────────────────────────────
interface Command { void execute(); }

class Light {
    public void turnOn() { System.out.println("Home Light ON"); }
}

class LightOnCommand implements Command {
    private final Light light;
    public LightOnCommand(Light light) { this.light = light; }
    public void execute() { light.turnOn(); }
}

class SmartRemote {
    private Command slot;
    public void setCommand(Command c) { this.slot = c; }
    public void pressButton() { slot.execute(); }
}

public class Main {
    public static void main(String[] args) {
        Light livingRoomLight = new Light();
        Command turnOn = new LightOnCommand(livingRoomLight);
        SmartRemote remote = new SmartRemote();
        remote.setCommand(turnOn);
        remote.pressButton();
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

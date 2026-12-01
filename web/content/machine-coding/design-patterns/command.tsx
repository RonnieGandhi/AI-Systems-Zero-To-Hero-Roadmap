import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Command Pattern";
export const summary = "Command wraps a request as an object, so it can be queued, logged, replayed or reversed by a caller that knows nothing about what it does. Reach for it when a problem needs undo and redo, delayed execution, a transaction log, or one action that is really a bundle of smaller ones.";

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
          <p>Command encapsulates a request as an object. The object holds the receiver and everything needed to run the action, so the code that triggers it no longer has to know what the action does.</p>
          <p>Once a request is an object, you can parameterize clients with different requests, queue or log requests, and support undoable operations by giving each command an <code>undo()</code> that reverses its <code>execute()</code>.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Command Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Seven problems build real command objects. Each row names the command classes in the Java blueprint and says what the problem does with them, which is almost always one of three things: undo them, queue them, or keep a log of them.</p>
          <ContentTable
            headers={[ "Problem", "Command", "Queues or Undo?" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/105-text-editor-undo-redo" className="content-internal-link">Text Editor with Undo and Redo</Link>,
              "Command": "`InsertCommand`, `DeleteCommand` and `ReplaceCommand` behind a `Command` interface with `execute` and `undo`",
              "Queues or Undo?": "Undo and redo. `UndoRedoManager` keeps an undo stack and a redo stack of commands"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/35-smart-home-system" className="content-internal-link">Smart Home System</Link>,
              "Command": "`LightOnCommand`, `LightOffCommand`, `LockCommand`, `UnlockCommand` and `MacroCommand`",
              "Queues or Undo?": "Undo. `RemoteControl` keeps a bounded history and `undoLastCommand` pops the newest one"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/19-digital-wallet" className="content-internal-link">Digital Wallet</Link>,
              "Command": "`P2PTransferCommand` behind `TransactionCommand`",
              "Queues or Undo?": "Undo. The service keeps a ledger and `rollbackTransaction` calls `undo()` on the matching transfer"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/29-stock-brokerage" className="content-internal-link">Stock Brokerage System</Link>,
              "Command": "`PlaceOrderCommand` behind `OrderCommand`",
              "Queues or Undo?": "Undo. `undo()` cancels the order that `execute()` placed"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link>,
              "Command": "`PutCommand` and `DeleteCommand` behind `DatabaseCommand`",
              "Queues or Undo?": "Log. Each `Transaction` records its commands, and a nested commit applies its changes to the parent as new commands"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/14-chess-game" className="content-internal-link">Chess Game</Link>,
              "Command": "`Move` with `execute(board)` and `undo(board)`",
              "Queues or Undo?": "Undo. `ChessGame` pushes each move on a history stack and also undoes a trial move that would expose the king"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link>,
              "Command": "`Job` wraps a `Runnable` task, which is a command with no undo",
              "Queues or Undo?": "Queue. Jobs wait in a priority queue ordered by fire time and a worker pool calls `job.getTask().run()` later"
            }
            ]}
          />
          <p>Two of these use looser forms. <code>Move</code> in the Chess Game has no <code>Command</code> interface and the Job Scheduler uses the JDK <code>Runnable</code>, but both package an action as an object that something else runs later or reverses. When a problem asks for history, rollback or deferred work, this is the shape to reach for. Restoring a saved snapshot instead of reversing each step is the neighbouring <Link prefetch={false} href="/machine-coding/design-patterns/memento" className="content-internal-link">Memento Pattern</Link>.</p>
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
// A text editor where each edit is a command, giving multi-level undo and
// redo.
//
// WHERE THE COMMAND FITS IN:
// Command is the Command interface declaring execute() and undo().
// AppendCommand is a Concrete Command. TextEditor is the Receiver.
// CommandHistory is the Invoker that runs commands and keeps the undo and redo
// stacks.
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
// A smart home remote with a single slot that runs whichever command is set,
// here turning a light on.
//
// WHERE THE COMMAND FITS IN:
// Command is the interface contract. LightOnCommand is a Concrete Command.
// Light is the Receiver. SmartRemote is the Invoker that triggers the command.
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

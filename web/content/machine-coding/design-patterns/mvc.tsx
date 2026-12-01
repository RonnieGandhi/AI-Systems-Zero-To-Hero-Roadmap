import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "MVC Pattern";
export const summary = "MVC splits an interface into a model that owns the data and the rules, a view that presents it, and a controller that turns user input into model changes and view refreshes. Reach for it when presentation and business logic must change, or be tested, independently of each other.";

export const content: ProblemContent = {
  slug: "mvc",
  title: "MVC Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>When business rules and presentation live in one class, changing how a result is displayed risks breaking the rule, and the rule cannot be tested without a screen. MVC separates the user interface (the View) from the business logic (the Model) and puts the coordination between them in a third piece (the Controller).</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "The Three Components",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Each component has one job, and the code below names a class for each of them.</p>
          <ContentTable
            headers={[ "Component", "Responsibility", "In the Code Below" ]}
            rows={[
            {
              "Component": "**Model**",
              "Responsibility": "Holds the data and enforces the business rules",
              "In the Code Below": "`TaskModel` holds a title and a completed flag"
            },
            {
              "Component": "**View**",
              "Responsibility": "Presents the model, for example as console output, JSON or an HTML template",
              "In the Code Below": "`TaskView` prints one line for a task, or an error message"
            },
            {
              "Component": "**Controller**",
              "Responsibility": "Handles input, updates the model and refreshes the view",
              "In the Code Below": "`TaskController` marks the task complete and then asks the view to redraw it"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where MVC Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>No problem in this collection implements a full model, view and controller split. They are headless engines that a small driver class exercises from the console, so the view is a line of output and the driver plays the controller. Few LLD problems need MVC, since the work is in the model and its rules rather than in a user interface.</p>
          <p>What you do find is the model-to-view half of the pattern, where the model tells a view to refresh after it changes. That half is the <Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer Pattern</Link>, and two problems show it clearly.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/105-text-editor-undo-redo" className="content-internal-link">Text Editor with Undo and Redo</Link> treats <code>TextEditor</code> as the model and <code>StatusBar</code> as a stand-in for a view. The editor calls <code>onChange</code> on every registered <code>EditorObserver</code> after each change, and the status bar redraws what it last showed.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/17-cricbuzz-scoreboard" className="content-internal-link">Cricbuzz Scoreboard</Link> treats <code>MatchScorecard</code> as the model and <code>WebDashboardObserver</code> as a view. Each call to <code>recordBall</code> pushes the new score and projection to it, so the scorecard never knows how the dashboard draws them.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Pattern in LLD Context",
      icon: "💻",
      content: (
        <div className="stack-md">
          <p>Both tabs build a task model, a view and a controller. In the first tab the controller marks the task complete and then asks the view to redraw it, so the model and the view never hold a reference to each other. The second tab is the smallest version, where the controller only asks the view to show the current task.</p>
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A task that can be marked complete, with its data kept apart from how it is
// printed.
//
// WHERE THE MVC FITS IN:
// TaskModel is the Model holding the title and completed flag. TaskView is
// the View that prints a task. TaskController is the Controller that updates
// the model and then asks the view to redraw.
// ────────────────────────────────────────────────────────────────────────────
// --- Model ---
class TaskModel {
    private String title;
    private boolean completed;

    public TaskModel(String title) { this.title = title; this.completed = false; }
    public String getTitle() { return title; }
    public boolean isCompleted() { return completed; }
    public void setCompleted(boolean completed) { this.completed = completed; }
}

// --- View ---
class TaskView {
    public void displayTask(TaskModel task) {
        String status = task.isCompleted() ? "[✓]" : "[ ]";
        System.out.println(status + " " + task.getTitle());
    }

    public void showError(String message) {
        System.out.println("ERROR: " + message);
    }
}

// --- Controller ---
class TaskController {
    private final TaskModel model;
    private final TaskView view;

    public TaskController(TaskModel model, TaskView view) {
        this.model = model;
        this.view = view;
    }

    public void markComplete() {
        model.setCompleted(true);
        view.displayTask(model);
    }

    public void render() {
        view.displayTask(model);
    }
}

public class Main {
    public static void main(String[] args) {
        TaskModel model = new TaskModel("Buy groceries");
        TaskView view = new TaskView();
        TaskController controller = new TaskController(model, view);

        controller.render();
        controller.markComplete();
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: TASK LIST DASHBOARD MVC ────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// The smallest version of a task display, where the task title is kept apart
// from how it is shown.
//
// WHERE THE MVC FITS IN:
// TaskModel is the Model holding the title. TaskView is the View that prints
// it. TaskController is the Controller whose updateView asks the view to show
// the current task.
// ────────────────────────────────────────────────────────────────────────────
class TaskModel {
    private String title;
    public TaskModel(String t) { this.title = t; }
    public String getTitle() { return title; }
}

class TaskView {
    public void showTask(TaskModel m) { System.out.println("Task Dashboard: " + m.getTitle()); }
}

class TaskController {
    private TaskModel model;
    private TaskView view;
    public TaskController(TaskModel m, TaskView v) { this.model = m; this.view = v; }
    public void updateView() { view.showTask(model); }
}

public class Main {
    public static void main(String[] args) {
        TaskModel model = new TaskModel("Implement MVC Pattern");
        TaskView view = new TaskView();
        TaskController controller = new TaskController(model, view);
        controller.updateView();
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

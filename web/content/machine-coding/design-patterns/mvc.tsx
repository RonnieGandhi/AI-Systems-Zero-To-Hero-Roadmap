import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "MVC Pattern";
export const summary = "Walkthrough of the MVC Pattern design pattern.";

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
          <p>Separate the user interface (View) from business logic (Model) and the coordination between them (Controller).</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "The Three Components",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Component", "Responsibility", "LLD Example" ]}
            rows={[
            {
              "Component": "**Model**",
              "Responsibility": "Data + business rules",
              "LLD Example": "`User`, `Order`, `Expense`"
            },
            {
              "Component": "**View**",
              "Responsibility": "Presentation / UI",
              "LLD Example": "Console output, JSON serialization, HTML template"
            },
            {
              "Component": "**Controller**",
              "Responsibility": "Handle input, update model, refresh view",
              "LLD Example": ""
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Pattern in LLD Context",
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
// A student details manager separating database tables from HTML UI widgets.
//
// WHERE THE MVC FITS IN:
// StudentModel is the Model. StudentView represents the View.
// StudentController acts as the Controller coordinating data updates and UI
// rerenders.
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
// A task dashboard widget separating task status and items from rendering
// dashboards.
//
// WHERE THE MVC FITS IN:
// TaskModel represents the Model. TaskView represents the View.
// TaskController acts as the Controller.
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

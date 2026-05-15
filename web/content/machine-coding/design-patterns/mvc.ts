export const title = "MVC Pattern";
export const summary = "| | |";
export const content = `# MVC Pattern

| | |
|---|---|
| **Study time** | 5 min |
| **Interview weight** | Low in backend LLD — more relevant for UI/frontend architecture |
| **Appears in** | Web frameworks (Spring MVC, Rails, Django), Desktop apps (Swing), Mobile apps |

## What Problem It Solves

Separate the user interface (View) from business logic (Model) and the coordination between them (Controller).

## The Three Components

| Component | Responsibility | LLD Example |
|---|---|---|
| **Model** | Data + business rules | \`User\`, \`Order\`, \`Expense\` |
| **View** | Presentation / UI | Console output, JSON serialization, HTML template |
| **Controller** | Handle input, update model, refresh view | \`UserController.createUser()\`, \`OrderController.list()\`

## Pattern in LLD Context

<!-- @tabs -->
// @java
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
}
// @python
class TaskModel:
    def __init__(self, title: str):
        self.title = title
        self.completed = False
    def toggle(self): self.completed = not self.completed

class TaskView:
    def display(self, model: TaskModel):
        status = "[✓]" if model.completed else "[ ]"
        print(f"{status} {model.title}")

class TaskController:
    def __init__(self, model: TaskModel, view: TaskView):
        self.model = model; self.view = view
    def render(self): self.view.display(self.model)
    def toggle(self): self.model.toggle(); self.render()

TaskController(TaskModel("Buy groceries"), TaskView()).toggle()
// @c++
#include <iostream>

class TaskModel {
    std::string title;
    bool completed = false;
public:
    TaskModel(const std::string& t) : title(t) {}
    std::string getTitle() const { return title; }
    bool isCompleted() const { return completed; }
    void toggle() { completed = !completed; }
};

int main() {
    TaskModel model("Buy groceries");
    std::cout << (model.isCompleted() ? "[✓]" : "[ ]") << model.getTitle() << "\n";
    model.toggle();
    return 0;
}
<!-- @endtabs -->

## 3-Minute Revision Card

- MVC = Model (data+rules) + View (presentation) + Controller (coordination)
- Model is independent of View. Controller mediates between them.
- In LLD interviews, you typically just define the Model + Service layer. MVC is implied.`;

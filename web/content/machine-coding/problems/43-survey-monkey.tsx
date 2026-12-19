import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Survey Monkey (Survey System)";
export const summary = "Design a survey platform supporting dynamic form creation with diverse question types, conditional logic (skip-logic), response collection, and result aggregation.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "Dynamic Form Modeling";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum QuestionType { CHOICE, SCALE, TEXT }

// Visitor Pattern for dynamic analytics aggregation
interface QuestionVisitor {
    void visit(ChoiceQuestion q);
    void visit(ScaleQuestion q);
    void visit(TextQuestion q);
}

abstract class Question {
    private final String id;
    private final String text;
    private final QuestionType type;

    public Question(String id, String text, QuestionType type) {
        this.id = id;
        this.text = text;
        this.type = type;
    }

    public String getId() { return id; }
    public String getText() { return text; }
    public QuestionType getType() { return type; }

    public abstract boolean validateResponse(Object answer);
    public abstract void accept(QuestionVisitor visitor);
}

class ChoiceQuestion extends Question {
    private final List<String> options;

    public ChoiceQuestion(String id, String text, List<String> options) {
        super(id, text, QuestionType.CHOICE);
        this.options = new ArrayList<>(options);
    }

    public List<String> getOptions() { return options; }

    @Override
    public boolean validateResponse(Object answer) {
        if (!(answer instanceof String)) return false;
        return options.contains(answer);
    }

    @Override
    public void accept(QuestionVisitor visitor) {
        visitor.visit(this);
    }
}

class ScaleQuestion extends Question {
    private final int minVal;
    private final int maxVal;

    public ScaleQuestion(String id, String text, int minVal, int maxVal) {
        super(id, text, QuestionType.SCALE);
        this.minVal = minVal;
        this.maxVal = maxVal;
    }

    public int getMinVal() { return minVal; }
    public int getMaxVal() { return maxVal; }

    @Override
    public boolean validateResponse(Object answer) {
        if (!(answer instanceof Integer)) return false;
        int val = (Integer) answer;
        return val >= minVal && val <= maxVal;
    }

    @Override
    public void accept(QuestionVisitor visitor) {
        visitor.visit(this);
    }
}

class TextQuestion extends Question {
    public TextQuestion(String id, String text) {
        super(id, text, QuestionType.TEXT);
    }

    @Override
    public boolean validateResponse(Object answer) {
        if (!(answer instanceof String)) return false;
        return !((String) answer).trim().isEmpty();
    }

    @Override
    public void accept(QuestionVisitor visitor) {
        visitor.visit(this);
    }
}

class SkipRule {
    private final String expectedAnswer;
    private final String jumpToQuestionId;

    public SkipRule(String expectedAnswer, String jumpToQuestionId) {
        this.expectedAnswer = expectedAnswer;
        this.jumpToQuestionId = jumpToQuestionId;
    }

    public String getExpectedAnswer() { return expectedAnswer; }
    public String getJumpToQuestionId() { return jumpToQuestionId; }
}

class SurveyResponse {
    private final String responseId;
    private final String surveyId;
    private final Map<String, Object> answers = new ConcurrentHashMap<>();

    public SurveyResponse(String responseId, String surveyId) {
        this.responseId = responseId;
        this.surveyId = surveyId;
    }

    public String getResponseId() { return responseId; }
    public String getSurveyId() { return surveyId; }
    public void putAnswer(String qId, Object answer) { answers.put(qId, answer); }
    public Object getAnswer(String qId) { return answers.get(qId); }
    public Map<String, Object> getAnswers() { return answers; }
}

class Survey {
    private final String id;
    private final List<Question> questions = new CopyOnWriteArrayList<>();
    private final Map<String, List<SkipRule>> skipRules = new ConcurrentHashMap<>();

    public Survey(String id) {
        this.id = id;
    }

    public String getId() { return id; }

    public void addQuestion(Question q) {
        questions.add(q);
    }

    public void addSkipRule(String questionId, String answer, String jumpToId) {
        skipRules.computeIfAbsent(questionId, k -> new CopyOnWriteArrayList<>())
                 .add(new SkipRule(answer, jumpToId));
    }

    public Question getQuestion(String qId) {
        for (Question q : questions) {
            if (q.getId().equals(qId)) return q;
        }
        return null;
    }

    public String getNextQuestionId(String currentId, Object answer) {
        // Evaluate skip-rules
        List<SkipRule> rules = skipRules.get(currentId);
        if (rules != null && answer != null) {
            for (SkipRule r : rules) {
                if (r.getExpectedAnswer().equalsIgnoreCase(answer.toString())) {
                    return r.getJumpToQuestionId();
                }
            }
        }

        // Sequential fallback
        for (int i = 0; i < questions.size() - 1; i++) {
            if (questions.get(i).getId().equals(currentId)) {
                return questions.get(i + 1).getId();
            }
        }
        return null; // Terminate survey
    }

    public List<Question> getQuestions() { return questions; }
}

class SurveyResponseValidator {
    public boolean validate(Survey survey, SurveyResponse response) {
        if (survey.getQuestions().isEmpty()) return true;

        String currentId = survey.getQuestions().get(0).getId();
        Set<String> expectedPath = new HashSet<>();

        while (currentId != null) {
            // A skip rule that loops back to a visited question would never end
            if (!expectedPath.add(currentId)) return false;
            Question q = survey.getQuestion(currentId);
            if (q == null) return false;
            Object ans = response.getAnswer(currentId);

            if (ans == null) {
                System.out.println("Validation fail: Missing answer on active logical path for question " + currentId);
                return false;
            }

            if (!q.validateResponse(ans)) {
                System.out.println("Validation fail: Invalid format value for question " + currentId + ": " + ans);
                return false;
            }

            currentId = survey.getNextQuestionId(currentId, ans);
        }

        // Check if any extra answers exist that were supposed to be skipped
        for (String qId : response.getAnswers().keySet()) {
            if (!expectedPath.contains(qId)) {
                System.out.println("Validation warning: Extra answer registered for skipped question " + qId);
                return false;
            }
        }

        return true;
    }
}

// Analytical Visitor implementation
class AnalyticsAggregator implements QuestionVisitor {
    private final List<SurveyResponse> responses;
    
    public AnalyticsAggregator(List<SurveyResponse> responses) {
        this.responses = responses;
    }

    @Override
    public void visit(ChoiceQuestion q) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (SurveyResponse res : responses) {
            Object ans = res.getAnswer(q.getId());
            if (ans != null) {
                counts.put(ans.toString(), counts.getOrDefault(ans.toString(), 0) + 1);
            }
        }
        System.out.println("Choice Question [" + q.getText() + "] Results: " + counts);
    }

    @Override
    public void visit(ScaleQuestion q) {
        double total = 0.0;
        int count = 0;
        for (SurveyResponse res : responses) {
            Object ans = res.getAnswer(q.getId());
            if (ans instanceof Integer) {
                total += (Integer) ans;
                count++;
            }
        }
        double avg = count == 0 ? 0.0 : total / count;
        System.out.println("Scale Question [" + q.getText() + "] Average Score: " + String.format("%.2f", avg));
    }

    @Override
    public void visit(TextQuestion q) {
        List<String> entries = new ArrayList<>();
        for (SurveyResponse res : responses) {
            Object ans = res.getAnswer(q.getId());
            if (ans != null) {
                entries.add(ans.toString());
            }
        }
        System.out.println("Text Question [" + q.getText() + "] Responses: " + entries);
    }
}

// Complete Simulation
public class Main {
    public static void main(String[] args) {
        Survey survey = new Survey("S-101");

        // Add Questions
        survey.addQuestion(new ChoiceQuestion("Q-1", "Do you own a car?", Arrays.asList("Yes", "No")));
        survey.addQuestion(new TextQuestion("Q-2", "What brand of car is it?"));
        survey.addQuestion(new ScaleQuestion("Q-3", "Rate your car satisfaction", 1, 5));

        // Skip logic: If Q-1 answer is "No", jump straight to Q-3 (skip Q-2)
        survey.addSkipRule("Q-1", "No", "Q-3");

        // 1. Create a valid "Yes" path response
        SurveyResponse res1 = new SurveyResponse("R-1", "S-101");
        res1.putAnswer("Q-1", "Yes");
        res1.putAnswer("Q-2", "Tesla Model 3");
        res1.putAnswer("Q-3", 5);

        // 2. Create a valid "No" path response (skipped Q-2)
        SurveyResponse res2 = new SurveyResponse("R-2", "S-101");
        res2.putAnswer("Q-1", "No");
        res2.putAnswer("Q-3", 4);

        // 3. Create an invalid response (submitted Q-2 answer but chose "No")
        SurveyResponse res3 = new SurveyResponse("R-3", "S-101");
        res3.putAnswer("Q-1", "No");
        res3.putAnswer("Q-2", "Toyota");
        res3.putAnswer("Q-3", 3);

        SurveyResponseValidator validator = new SurveyResponseValidator();
        System.out.println("Is response 1 valid? " + validator.validate(survey, res1));
        System.out.println("Is response 2 valid? " + validator.validate(survey, res2));
        System.out.println("Is response 3 valid? " + validator.validate(survey, res3));

        // 4. Run visitor analytics
        System.out.println("\\n--- Aggregating Analytics ---");
        List<SurveyResponse> allResponses = Arrays.asList(res1, res2);
        AnalyticsAggregator aggregator = new AnalyticsAggregator(allResponses);
        
        for (Question q : survey.getQuestions()) {
            q.accept(aggregator);
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum QuestionType {
  CHOICE = "CHOICE",
  SCALE = "SCALE",
  TEXT = "TEXT"
}

export interface QuestionVisitor {
  visitChoice(q: ChoiceQuestion): void;
  visitScale(q: ScaleQuestion): void;
  visitText(q: TextQuestion): void;
}

export abstract class Question {
  constructor(
    public readonly id: string,
    public readonly text: string,
    public readonly type: QuestionType
  ) {}

  public abstract validateResponse(answer: any): boolean;
  public abstract accept(visitor: QuestionVisitor): void;
}

export class ChoiceQuestion extends Question {
  constructor(
    id: string,
    text: string,
    public readonly options: string[]
  ) {
    super(id, text, QuestionType.CHOICE);
  }

  public validateResponse(answer: any): boolean {
    return typeof answer === "string" && this.options.includes(answer);
  }

  public accept(visitor: QuestionVisitor): void {
    visitor.visitChoice(this);
  }
}

export class ScaleQuestion extends Question {
  constructor(
    id: string,
    text: string,
    public readonly minVal: number,
    public readonly maxVal: number
  ) {
    super(id, text, QuestionType.SCALE);
  }

  public validateResponse(answer: any): boolean {
    return typeof answer === "number" && answer >= this.minVal && answer <= this.maxVal;
  }

  public accept(visitor: QuestionVisitor): void {
    visitor.visitScale(this);
  }
}

export class TextQuestion extends Question {
  constructor(id: string, text: string) {
    super(id, text, QuestionType.TEXT);
  }

  public validateResponse(answer: any): boolean {
    return typeof answer === "string" && answer.trim().length > 0;
  }

  public accept(visitor: QuestionVisitor): void {
    visitor.visitText(this);
  }
}

export class SkipRule {
  constructor(
    public readonly expectedAnswer: string,
    public readonly jumpToQuestionId: string
  ) {}
}

export class SurveyResponse {
  public readonly answers = new Map<string, any>();
  constructor(
    public readonly responseId: string,
    public readonly surveyId: string
  ) {}

  public putAnswer(qId: string, answer: any): void {
    this.answers.set(qId, answer);
  }

  public getAnswer(qId: string): any {
    return this.answers.get(qId);
  }
}

export class Survey {
  private readonly questions: Question[] = [];
  private readonly skipRules = new Map<string, SkipRule[]>();

  constructor(public readonly id: string) {}

  public addQuestion(q: Question): void {
    this.questions.push(q);
  }

  public addSkipRule(questionId: string, answer: string, jumpToId: string): void {
    if (!this.skipRules.has(questionId)) {
      this.skipRules.set(questionId, []);
    }
    this.skipRules.get(questionId)!.push(new SkipRule(answer, jumpToId));
  }

  public getQuestion(qId: string): Question | undefined {
    return this.questions.find(q => q.id === qId);
  }

  public getNextQuestionId(currentId: string, answer: any): string | null {
    const rules = this.skipRules.get(currentId);
    if (rules && answer !== undefined && answer !== null) {
      const match = rules.find(r => r.expectedAnswer.toLowerCase() === String(answer).toLowerCase());
      if (match) return match.jumpToQuestionId;
    }

    const idx = this.questions.findIndex(q => q.id === currentId);
    if (idx !== -1 && idx < this.questions.length - 1) {
      return this.questions[idx + 1].id;
    }
    return null;
  }

  public getQuestions(): Question[] {
    return [...this.questions];
  }
}

export class SurveyResponseValidator {
  public validate(survey: Survey, response: SurveyResponse): boolean {
    const questions = survey.getQuestions();
    if (questions.length === 0) return true;

    let currentId: string | null = questions[0].id;
    const expectedPath = new Set<string>();

    while (currentId !== null) {
      // A skip rule that loops back to a visited question would never end
      if (expectedPath.has(currentId)) return false;
      expectedPath.add(currentId);
      const q = survey.getQuestion(currentId);
      if (!q) return false;

      const ans = response.getAnswer(currentId);
      if (ans === undefined || ans === null) return false;
      if (!q.validateResponse(ans)) return false;

      currentId = survey.getNextQuestionId(currentId, ans);
    }

    let extraKeyFlag = false;
    response.answers.forEach((_, key) => {
      if (!expectedPath.has(key)) {
        extraKeyFlag = true;
      }
    });

    return !extraKeyFlag;
  }
}

// A concrete visitor that aggregates analytics across collected responses.
export class AnalyticsAggregator implements QuestionVisitor {
  constructor(private readonly responses: SurveyResponse[]) {}

  public visitChoice(q: ChoiceQuestion): void {
    const counts = new Map<string, number>();
    this.responses.forEach((res) => {
      const ans = res.getAnswer(q.id);
      if (ans !== undefined && ans !== null) {
        counts.set(String(ans), (counts.get(String(ans)) || 0) + 1);
      }
    });
    console.log("Choice Question [" + q.text + "] Results: " + JSON.stringify(Object.fromEntries(counts)));
  }

  public visitScale(q: ScaleQuestion): void {
    let total = 0;
    let count = 0;
    this.responses.forEach((res) => {
      const ans = res.getAnswer(q.id);
      if (typeof ans === "number") {
        total += ans;
        count++;
      }
    });
    const avg = count === 0 ? 0 : total / count;
    console.log("Scale Question [" + q.text + "] Average Score: " + avg.toFixed(2));
  }

  public visitText(q: TextQuestion): void {
    const entries: string[] = [];
    this.responses.forEach((res) => {
      const ans = res.getAnswer(q.id);
      if (ans !== undefined && ans !== null) entries.push(String(ans));
    });
    console.log("Text Question [" + q.text + "] Responses: " + JSON.stringify(entries));
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  const survey = new Survey("S-101");
  survey.addQuestion(new ChoiceQuestion("Q-1", "Do you own a car?", ["Yes", "No"]));
  survey.addQuestion(new TextQuestion("Q-2", "What brand of car is it?"));
  survey.addQuestion(new ScaleQuestion("Q-3", "Rate your car satisfaction", 1, 5));

  // Skip logic: if Q-1 is "No", jump straight to Q-3 (skip Q-2).
  survey.addSkipRule("Q-1", "No", "Q-3");

  const res1 = new SurveyResponse("R-1", "S-101");
  res1.putAnswer("Q-1", "Yes");
  res1.putAnswer("Q-2", "Tesla Model 3");
  res1.putAnswer("Q-3", 5);

  const res2 = new SurveyResponse("R-2", "S-101");
  res2.putAnswer("Q-1", "No");
  res2.putAnswer("Q-3", 4);

  const res3 = new SurveyResponse("R-3", "S-101"); // invalid: answered Q-2 but chose "No"
  res3.putAnswer("Q-1", "No");
  res3.putAnswer("Q-2", "Toyota");
  res3.putAnswer("Q-3", 3);

  const validator = new SurveyResponseValidator();
  console.log("Is response 1 valid? " + validator.validate(survey, res1));
  console.log("Is response 2 valid? " + validator.validate(survey, res2));
  console.log("Is response 3 valid? " + validator.validate(survey, res3));

  console.log("\\n--- Aggregating Analytics ---");
  const aggregator = new AnalyticsAggregator([res1, res2]);
  survey.getQuestions().forEach((q) => q.accept(aggregator));
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from enum import Enum
from typing import List, Dict, Set, Any, Optional

class QuestionType(Enum):
    CHOICE = 1
    SCALE = 2
    TEXT = 3

class QuestionVisitor:
    def visit_choice(self, q: 'ChoiceQuestion'):
        pass
    def visit_scale(self, q: 'ScaleQuestion'):
        pass
    def visit_text(self, q: 'TextQuestion'):
        pass

class Question:
    def __init__(self, q_id: str, text: str, q_type: QuestionType):
        self.id = q_id
        self.text = text
        self.type = q_type

    def validate_response(self, answer: Any) -> bool:
        pass

    def accept(self, visitor: QuestionVisitor):
        pass

class ChoiceQuestion(Question):
    def __init__(self, q_id: str, text: str, options: List[str]):
        super().__init__(q_id, text, QuestionType.CHOICE)
        self.options = options

    def validate_response(self, answer: Any) -> bool:
        return isinstance(answer, str) and answer in self.options

    def accept(self, visitor: QuestionVisitor):
        visitor.visit_choice(self)

class ScaleQuestion(Question):
    def __init__(self, q_id: str, text: str, min_val: int, max_val: int):
        super().__init__(q_id, text, QuestionType.SCALE)
        self.min_val = min_val
        self.max_val = max_val

    def validate_response(self, answer: Any) -> bool:
        return isinstance(answer, int) and self.min_val <= answer <= self.max_val

    def accept(self, visitor: QuestionVisitor):
        visitor.visit_scale(self)

class TextQuestion(Question):
    def __init__(self, q_id: str, text: str):
        super().__init__(q_id, text, QuestionType.TEXT)

    def validate_response(self, answer: Any) -> bool:
        return isinstance(answer, str) and len(answer.strip()) > 0

    def accept(self, visitor: QuestionVisitor):
        visitor.visit_text(self)

class SkipRule:
    def __init__(self, expected_answer: str, jump_to_question_id: str):
        self.expected_answer = expected_answer
        self.jump_to_question_id = jump_to_question_id

class SurveyResponse:
    def __init__(self, response_id: str, survey_id: str):
        self.response_id = response_id
        self.survey_id = survey_id
        self.answers: Dict[str, Any] = {}
        self._lock = threading.Lock()

    def put_answer(self, q_id: str, answer: Any):
        with self._lock:
            self.answers[q_id] = answer

    def get_answer(self, q_id: str) -> Any:
        with self._lock:
            return self.answers.get(q_id)

class Survey:
    def __init__(self, survey_id: str):
        self.id = survey_id
        self.questions: List[Question] = []
        self.skip_rules: Dict[str, List[SkipRule]] = {}
        self._lock = threading.Lock()

    def add_question(self, q: Question):
        with self._lock:
            self.questions.append(q)

    def add_skip_rule(self, question_id: str, answer: str, jump_to_id: str):
        with self._lock:
            if question_id not in self.skip_rules:
                self.skip_rules[question_id] = []
            self.skip_rules[question_id].append(SkipRule(answer, jump_to_id))

    def get_question(self, q_id: str) -> Optional[Question]:
        with self._lock:
            for q in self.questions:
                if q.id == q_id:
                    return q
            return None

    def get_next_question_id(self, current_id: str, answer: Any) -> Optional[str]:
        with self._lock:
            rules = self.skip_rules.get(current_id, [])
            if rules and answer is not None:
                for r in rules:
                    if r.expected_answer.lower() == str(answer).lower():
                        return r.jump_to_question_id

            for i in range(len(self.questions) - 1):
                if self.questions[i].id == current_id:
                    return self.questions[i + 1].id
            return None

class SurveyResponseValidator:
    def validate(self, survey: Survey, response: SurveyResponse) -> bool:
        if not survey.questions:
            return True

        current_id = survey.questions[0].id
        expected_path = set()

        while current_id is not None:
            # A skip rule that loops back to a visited question would never end
            if current_id in expected_path:
                return False
            expected_path.add(current_id)
            q = survey.get_question(current_id)
            if not q:
                return False

            ans = response.get_answer(current_id)
            if ans is None:
                print(f"Validation fail: Missing answer on active logical path for question {current_id}")
                return False

            if not q.validate_response(ans):
                print(f"Validation fail: Invalid format value for question {current_id}: {ans}")
                return False

            current_id = survey.get_next_question_id(current_id, ans)

        # Check if any extra answers exist that were supposed to be skipped
        extra_key_flag = False
        for q_id in response.answers.keys():
            if q_id not in expected_path:
                print(f"Validation warning: Extra answer registered for skipped question {q_id}")
                extra_key_flag = True

        return not extra_key_flag

# Analytical Visitor implementation
class AnalyticsAggregator(QuestionVisitor):
    def __init__(self, responses: List[SurveyResponse]):
        self.responses = responses

    def visit_choice(self, q: ChoiceQuestion):
        counts = {}
        for res in self.responses:
            ans = res.get_answer(q.id)
            if ans is not None:
                counts[str(ans)] = counts.get(str(ans), 0) + 1
        print(f"Choice Question [{q.text}] Results: {counts}")

    def visit_scale(self, q: ScaleQuestion):
        total = 0.0
        count = 0
        for res in self.responses:
            ans = res.get_answer(q.id)
            if isinstance(ans, int):
                total += ans
                count += 1
        avg = 0.0 if count == 0 else total / count
        print(f"Scale Question [{q.text}] Average Score: {avg:.2f}")

    def visit_text(self, q: TextQuestion):
        entries = []
        for res in self.responses:
            ans = res.get_answer(q.id)
            if ans is not None:
                entries.append(str(ans))
        print(f"Text Question [{q.text}] Responses: {entries}")

# Complete Simulation
if __name__ == '__main__':
    survey = Survey("S-101")

    # Add Questions
    survey.add_question(ChoiceQuestion("Q-1", "Do you own a car?", ["Yes", "No"]))
    survey.add_question(TextQuestion("Q-2", "What brand of car is it?"))
    survey.add_question(ScaleQuestion("Q-3", "Rate your car satisfaction", 1, 5))

    # Skip logic: If Q-1 answer is "No", jump straight to Q-3 (skip Q-2)
    survey.add_skip_rule("Q-1", "No", "Q-3")

    # 1. Create a valid "Yes" path response
    res1 = SurveyResponse("R-1", "S-101")
    res1.put_answer("Q-1", "Yes")
    res1.put_answer("Q-2", "Tesla Model 3")
    res1.put_answer("Q-3", 5)

    # 2. Create a valid "No" path response (skipped Q-2)
    res2 = SurveyResponse("R-2", "S-101")
    res2.put_answer("Q-1", "No")
    res2.put_answer("Q-3", 4)

    # 3. Create an invalid response (submitted Q-2 answer but chose "No")
    res3 = SurveyResponse("R-3", "S-101")
    res3.put_answer("Q-1", "No")
    res3.put_answer("Q-2", "Toyota")
    res3.put_answer("Q-3", 3)

    validator = SurveyResponseValidator()
    print(f"Is response 1 valid? {validator.validate(survey, res1)}")
    print(f"Is response 2 valid? {validator.validate(survey, res2)}")
    print(f"Is response 3 valid? {validator.validate(survey, res3)}")

    # 4. Run visitor analytics
    print("\\n--- Aggregating Analytics ---")
    all_responses = [res1, res2]
    aggregator = AnalyticsAggregator(all_responses)

    for q in survey.questions:
        q.accept(aggregator)
`;

export const content: ProblemContent = {
  slug: "43-survey-monkey",
  quickCard: {
    kind: "lld",
    entities: [
      "Survey",
      "Question",
      "SkipRule",
      "SurveyResponse",
      "SurveyResponseValidator",
      "QuestionVisitor",
      "AnalyticsAggregator",
    ],
    patterns: [
      { pattern: "Visitor", where: "`AnalyticsAggregator` implements `QuestionVisitor`, so choice counts, scale averages and text lists stay out of the `Question` classes." },
      { pattern: "Strategy", where: "Each `Question` subclass is a swappable rule behind `validateResponse()`, so new types never touch `Survey`." },
    ],
    keyIdea: "Routing is a pure function of the current answer. `Survey.getNextQuestionId()` checks that question's `SkipRule` list, else falls to the next question in order, so one traversal drives both live navigation and final validation.",
    hazard: "A client submits an answer for a question its branch skipped. `SurveyResponseValidator` replays the path from the first question, demands a valid answer at each step and rejects any answer off that path.",
    extensions: [
      "Add a ranking question type by subclassing `Question` and adding one `visit()` overload to `QuestionVisitor`.",
      "Compound skip conditions: swap the single `expectedAnswer` match in `SkipRule` for a predicate over several answers.",
      "Save and resume a partial `SurveyResponse` by persisting its answers map, then replay the path on return.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants a respondent to skip a question when two earlier answers match together. What breaks in the current design?",
        answer: "SkipRule holds one expectedAnswer string and getNextQuestionId only sees the current answer, so it cannot express a joint condition. I would replace expectedAnswer with a small Condition interface evaluated against the whole SurveyResponse, and pass the response into getNextQuestionId. The validator already walks the path, so it just forwards the response. The cost is that routing is no longer a pure function of one answer, so tests need fuller fixtures.",
        level: "senior",
      },
      {
        question: "Two skip rules on the same question both match the answer. Which one wins, and is that safe?",
        answer: "getNextQuestionId loops over the CopyOnWriteArrayList in insertion order and returns the first rule whose expectedAnswer matches ignoring case. So the earliest addSkipRule call wins, and the later one is silently dead. That is deterministic but easy to get wrong. I would reject a duplicate expectedAnswer inside addSkipRule, or document first match wins, because validation and live navigation share this same lookup and must agree.",
        level: "senior",
      },
      {
        question: "A skip rule jumps backward to an earlier question. What does the validator do and why?",
        answer: "SurveyResponseValidator adds each id to expectedPath and returns false when add fails, so a backward jump ends validation instead of looping forever. A jump to an unknown id also fails because getQuestion returns null. The failure mode is that the author only learns this when a respondent submits. A better seam is checking the rule graph for cycles and missing targets inside addSkipRule or at publish time.",
        level: "senior",
      },
      {
        question: "An author edits the survey while thousands of people are submitting. What does the current code guarantee?",
        answer: "Only that each collection read is safe. CopyOnWriteArrayList and ConcurrentHashMap prevent torn lists, but validate makes many separate reads, so one run can see the old question list and a newer skip rule. The concurrency section lists this as a known limit. The fix is a publish step that freezes a Survey into an immutable version, and each SurveyResponse stores the version it was started against. The cost is a copy per edit and a versioned id.",
        level: "staff",
      },
      {
        question: "Responses grow to 50 million and the analytics page must stay fast. What breaks in AnalyticsAggregator?",
        answer: "AnalyticsAggregator takes a full List of SurveyResponse and each visit method scans all of it once per question, so cost is questions times responses and everything sits in memory. At that size I would keep the visitor shape but make it incremental. Each visit method would fold a single new answer into stored counters when a response is accepted. Reads become cheap, but you must handle late edits and backfill when a question type is added.",
        level: "staff",
      },
      {
        question: "How do you test the skip logic and validator deterministically?",
        answer: "No clock or randomness is involved, so tests are plain table cases. Build the Q-1, Q-2, Q-3 survey from Main, add the No to Q-3 rule, then assert validate on the three responses. Add cases for a missing answer on the path, a wrong type such as a string for ScaleQuestion, a case mismatch like no versus No, a backward rule, and an extra answer for a skipped question. Pure routing makes each case one line.",
        level: "senior",
      },
      {
        question: "Why not put the aggregation logic inside each Question subclass instead of using QuestionVisitor?",
        answer: "It would work for the three types, but every new report such as CSV export or median would force edits to ChoiceQuestion, ScaleQuestion and TextQuestion, and the model would depend on reporting. With QuestionVisitor, a new report is one new class and Question stays unchanged. The tradeoff is the reverse axis. Adding a new question type means touching QuestionVisitor and every visitor, so Visitor fits when reports change more than types.",
        level: "senior",
      },
    ],
  },
  title: "Survey Monkey (Survey System)",
  order: 43,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Dynamic Form Schemas</strong>: Create surveys composed of diverse question types (Choice, Text, Scale).</li>
              <li><strong>Skip-Logic Rule Routing</strong>: Define skip rules (e.g., if Q1 is 'No', skip to Q5) to navigate forms dynamically.</li>
              <li><strong>Strict Path Validation</strong>: Verify that submitted survey responses follow a valid logical path on form completion.</li>
              <li><strong>Analytics Aggregation</strong>: Aggregate answers by question type (choice counts, mean rating scores) using the <em>Visitor Design Pattern</em>.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Third-Party Email Dispatchers</strong>: Excludes direct integration with Mailchimp or transactional SMTP client configurations.</li>
              <li><strong>No Machine Learning Sentiment Extractors</strong>: Bypasses automatic NLP sentiment analysis for text-based answers.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A survey owns an ordered list of polymorphic questions plus a map of skip rules. Each question subclass validates its own answers and accepts a visitor for analytics. A validator walks the logical path while an aggregator computes per-type statistics. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Survey Monkey  ·  UML Class Diagram
========================================================================================================

                                ┌───────────────────────────────────────────────────────┐
                                │                        Survey                         │
                                ├───────────────────────────────────────────────────────┤
                                │ - id: String                                          │
                                │ - questions: List<Question>                           │
                                │ - skipRules: Map<String, List<SkipRule>>              │
                                ├───────────────────────────────────────────────────────┤
                                │ + addQuestion(q)                                      │
                                │ + addSkipRule(qId, ans, jumpTo)                       │
                                │ + getNextQuestionId(cur, ans): String  «AHA routing»  │
                                └───────────────────────────┬───────────────────────────┘
                                                            │
                    ┌───────────────────────────────────────┼──────────────────────────────────────┐
                    │ owns                                  │ maps                                 │ collects
                    ▼                                       ▼                                      ▼
  ┌───────────────────────────────────┐      ┌─────────────────────────────┐      ┌─────────────────────────────────┐
  │            «abstract»             │      │          SkipRule           │      │         SurveyResponse          │
  │             Question              │      ├─────────────────────────────┤      ├─────────────────────────────────┤
  ├───────────────────────────────────┤      │ - expectedAnswer: String    │      │ - responseId, surveyId: String  │
  │ - id, text: String                │      │ - jumpToQuestionId: String  │      │ - answers: Map<String, Object>  │
  │ - type: QuestionType              │      └─────────────────────────────┘      ├─────────────────────────────────┤
  ├───────────────────────────────────┤                                           │ + putAnswer(qId, ans)           │
  │ + validateResponse(ans): boolean  │                                           │ + getAnswer(qId)                │
  │ + accept(visitor): void           │                                           └─────────────────────────────────┘
  └─────────────────△─────────────────┘
                    ┊
            extends ┊
                    ┊
   ┌────────────────┴───────────────┐
   │          «subclasses»          │
   │ Choice / Scale / Text Question │
   ├────────────────────────────────┤
   │ + validateResponse(ans)        │
   │ + accept(visitor)              │
   └────────────────────────────────┘

  ┌────────────────────────────────────────────────────┐        ┌─────────────────────────────┐
  │              SurveyResponseValidator               │        │         «interface»         │
  ├────────────────────────────────────────────────────┤        │       QuestionVisitor       │
  │ + validate(survey, resp): boolean  «replays path»  │        ├─────────────────────────────┤
  └────────────────────────────────────────────────────┘        │ + visit(Choice/Scale/Text)  │
                                                                └──────────────△──────────────┘
                                                                               ┊
                                                                    implements ┊
                                                                               ┊
                                                            ┌──────────────────┴─────────────────┐
                                                            │        AnalyticsAggregator         │
                                                            ├────────────────────────────────────┤
                                                            │ - responses: List<SurveyResponse>  │
                                                            ├────────────────────────────────────┤
                                                            │ + visit(..)  «per-type stats»      │
                                                            └────────────────────────────────────┘

  AHA: validation REPLAYS the skip-logic path server-side; any answer outside the
  computed path (e.g. answering a skipped question) is rejected as inconsistent.

  Legend:   ◆── owns    ──▶ owns/maps/collects    △── extends / implements
`} />
          <ul>
            <li><strong>Polymorphic questions</strong>: <code>Question</code> subclasses encapsulate their own validation so new types extend the survey without touching existing code.</li>
            <li><strong>Conditional routing</strong>: <code>SkipRule</code> maps an answer to a jump target, turning a flat list into a branching form.</li>
            <li><strong>Double-dispatch analytics</strong>: <code>QuestionVisitor</code> lets the aggregator compute type-specific stats without the questions knowing about reporting.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Visitor Pattern (Result Aggregators)</strong>:
              Using visitors to aggregate results avoids adding analytics code to <code>Question</code> classes, satisfying the Open-Closed Principle.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Question</code> manages dynamic layouts; <code>SkipRule</code> handles logical routing; <code>AnalyticsAggregator</code> calculates analytics.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Skip-Logic Path Traversal & Validation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The heart of a survey engine is not storing answers, it is deciding which questions a respondent should see and then proving that the answers they submitted match a legal journey through that branching form.</p>
          <h3>Routing Is A Rule Lookup With A Sequential Fallback</h3>
          <p>After each answer, the engine checks that question&rsquo;s skip rules. If an answer matches a rule, it jumps to that rule&rsquo;s target question. Otherwise it falls through to the next question in order. A null result means the survey is complete. This keeps the common linear case trivial while still supporting arbitrary branches.</p>
          <h3>Validation Replays The Path, It Does Not Trust The Client</h3>
          <p>The aha moment is that validation reconstructs the expected path server-side rather than accepting whatever set of answers arrives. Starting at the first question, it follows the same routing logic the respondent did, collecting the set of questions that <em>should</em> have been answered. Every question on that path must have a valid answer, and crucially, any answer outside that path is a red flag. If a respondent chose a branch that skips Q2 yet still submitted an answer for Q2, the data is inconsistent and gets rejected.</p>
          <ol>
            <li>Start at the first question and add it to the expected path.</li>
            <li>Require a present, format-valid answer for the current question.</li>
            <li>Compute the next question via skip rules, else sequentially.</li>
            <li>Repeat until the path terminates, then reject any extra answers for skipped questions.</li>
            <li>A skip rule that points back to a visited question, or to an unknown one, fails validation instead of looping or crashing.</li>
          </ol>
          <p>Because routing is a pure function of the current answer, the same traversal powers both live navigation and after-the-fact validation, guaranteeing they never disagree.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Interactive Skip Logic Routing</h3>
          <ol>
            <li>The respondent answers the current question, and the client sends the question ID and value.</li>
            <li>Query active skip rules for the current question:
              <ol type="a">
                <li>If a matching skip condition is met, return the target question ID.</li>
                <li>If no skip rule matches, return the next sequential question ID in the survey.</li>
              </ol>
            </li>
            <li>The client shows the returned question.</li>
            <li>On final submission, <code>SurveyResponseValidator</code> replays the path from the first question and checks the submitted answers against it.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            The blueprints guard individual collections but do not make a whole validation atomic, so this section lists exactly what is and is not protected.
          </p>
          <ul>
            <li><strong>Java</strong>: <code>Survey</code> keeps questions in a <code>CopyOnWriteArrayList</code> and skip rules in a <code>ConcurrentHashMap</code> of copy-on-write lists, and <code>SurveyResponse</code> uses a <code>ConcurrentHashMap</code>. Readers never see a torn list.</li>
            <li><strong>Python</strong>: <code>Survey</code> and <code>SurveyResponse</code> each hold one <code>threading.Lock</code> around single reads and writes. The validator reads <code>survey.questions</code> and <code>response.answers</code> directly without the lock.</li>
            <li><strong>TypeScript</strong>: single-threaded, so there is no locking. <code>getQuestions()</code> returns a copy.</li>
            <li><strong>Stateless routing</strong>: <code>getNextQuestionId()</code> and the validator keep no state between calls, so many responses can be validated in parallel against one survey.</li>
            <li><strong>Known limitation</strong>: validation is a sequence of separate reads, not one atomic snapshot. If a survey is edited or an answer is added while a response is being validated, the result can mix old and new state. Publishing a survey as immutable before collecting responses avoids this.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs demonstrating dynamic skip logic in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A survey engine is a polymorphic schema with rule-based routing and visitor analytics, so it connects to other builder-style and rule-engine designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/04-meeting-scheduler" className="content-internal-link">Meeting Scheduler</Link> shares dynamic form input and constraint validation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/36-coupon-management" className="content-internal-link">Coupon Management</Link> shares the conditional rule-engine pattern.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/09-tic-tac-toe" className="content-internal-link">Tic Tac Toe</Link> shares pluggable validation strategies over a changing state.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/visitor" className="content-internal-link">Visitor</Link> aggregates analytics per question type.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> isolates per-question validation rules.</li>
          </ul>
        </div>
      ),
    },
  ],
};

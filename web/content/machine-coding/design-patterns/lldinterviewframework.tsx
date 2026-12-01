import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { ContentTable } from "@/content/components/content-table";
import Link from "@/components/link";

export const title = "LLD Interview Framework";
export const summary = "A step by step process for a 45 to 60 minute machine coding round, from clarifying questions and entity extraction to a thin orchestrator, a concurrency checklist, a proving driver and a clean answer to the extension request.";

export const content: ProblemContent = {
  slug: "lldinterviewframework",
  title: "LLD Interview Framework",
  order: 36,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A machine coding round hands you a vague problem statement, one editor and roughly an hour. The usual failure is not a missing design pattern. It is starting to type classes after one minute of reading, discovering a missing requirement at minute thirty, and having no working output at minute sixty. This framework replaces that with a fixed order of work in which every step produces something small that can be checked before the next step starts.</p>
          <p>Interviewers score five things, and the framework produces them in the same order. They look at whether you scoped the problem, whether the model matches the requirements, whether the public API is clean, whether the code runs and stays correct under concurrent callers, and whether the design survives one follow-up change. Each section below maps to one of those scores.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "The Timed Plan for a 45 to 60 Minute Round",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Seven slices cover the whole round. The table gives minutes for a 60 minute round and for a 45 minute round, plus what each slice must produce and why it sits where it does in the order.</p>
          <ContentTable
            headers={["Slice", "60 min", "45 min", "What you produce", "Why this slice exists"]}
            rows={[
              {
                "Slice": "**1. Clarify**",
                "60 min": "5",
                "45 min": "4",
                "What you produce": "Five lines of agreed scope and a list of what is out",
                "Why this slice exists": "A wrong assumption found now costs seconds, and the same assumption found at minute thirty costs the whole design"
              },
              {
                "Slice": "**2. Entities and relationships**",
                "60 min": "5",
                "45 min": "4",
                "What you produce": "Nouns turned into classes, with a sketch of who owns whom",
                "Why this slice exists": "Code written against a wrong model gets rewritten, so the model is checked while it is still a list of names"
              },
              {
                "Slice": "**3. API and flow**",
                "60 min": "5",
                "45 min": "4",
                "What you produce": "Public method signatures and the main flow in words",
                "Why this slice exists": "Fixing the contract before the implementation means you never rewrite the callers"
              },
              {
                "Slice": "**4. Code the core**",
                "60 min": "25",
                "45 min": "20",
                "What you produce": "Entities, the orchestrator and the main flow, compiling and running",
                "Why this slice exists": "The longest slice, spent on the happy path and the rules you named, writing the smallest class that makes the flow run"
              },
              {
                "Slice": "**5. Concurrency pass**",
                "60 min": "5",
                "45 min": "4",
                "What you produce": "A named guard around every shared mutable structure",
                "Why this slice exists": "It comes after the core works so you guard real code instead of imagined code"
              },
              {
                "Slice": "**6. Driver and edge cases**",
                "60 min": "5",
                "45 min": "4",
                "What you produce": "A main method that prints results for the happy path and three edge cases",
                "Why this slice exists": "Printed output the interviewer can see is worth more than any claim that it works"
              },
              {
                "Slice": "**7. Extension**",
                "60 min": "10",
                "45 min": "5",
                "What you produce": "One follow-up change made as a small diff, then the driver run again",
                "Why this slice exists": "The last question is almost always a change request, and unspent time keeps the answer calm"
              }
            ]}
          />
          <p>If you fall behind, cut polish from the code slice and never cut the concurrency pass or the driver. A design that runs and is guarded beats a more complete design that was never executed. Say the time out loud at each slice boundary so the interviewer sees you managing the clock.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Clarifying Questions Checklist",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Spend the first five minutes asking questions from this checklist, and write the answers as comments at the top of the file. Each question exists because its answer changes a concrete part of the design.</p>
          <ContentTable
            headers={["Area", "Question to ask", "What it changes in the design"]}
            rows={[
              {
                "Area": "**Scope**",
                "Question to ask": "Which operations must work today, and which are explicitly out of scope?",
                "What it changes in the design": "Decides the public API and the entity list, and gives you permission to ignore everything else"
              },
              {
                "Area": "**Scale**",
                "Question to ask": "Roughly how many entities and how many requests should this handle?",
                "What it changes in the design": "A few hundred entities in memory means plain maps and lists, so indexes and sharding can be skipped. Millions of entities changes the data structures."
              },
              {
                "Area": "**Concurrency**",
                "Question to ask": "Can several callers use it at the same moment, and which operation must never be wrong when they do?",
                "What it changes in the design": "Tells you whether the concurrency pass is required and which invariant it protects"
              },
              {
                "Area": "**Persistence**",
                "Question to ask": "Is in-memory state enough, or must data survive a restart?",
                "What it changes in the design": "In-memory means no storage layer. Saying you would add a repository interface later is enough."
              },
              {
                "Area": "**What to skip**",
                "Question to ask": "May I stub payments, authentication, notifications and any user interface?",
                "What it changes in the design": "Buys back ten minutes. Get the yes out loud so skipping is a decision and not an omission."
              },
              {
                "Area": "**Rules and ties**",
                "Question to ask": "What should happen on a tie, a failure or a duplicate request?",
                "What it changes in the design": "Surfaces the edge cases you will later prove in the driver"
              }
            ]}
          />
          <p>Finish by restating the scope in two sentences and naming any assumption the interviewer did not answer. A correction at this point costs one sentence, and it also shows that you treat requirements as something to pin down before building.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "From Requirements to Entities and Relationships",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Read the requirements once and underline every noun and every verb. Nouns are candidate entities and verbs are candidate methods, but most nouns should not become classes. The table shows how to sort what you underlined.</p>
          <ContentTable
            headers={["Signal in the requirements", "Becomes", "Parking Lot example"]}
            rows={[
              {
                "Signal in the requirements": "**A noun with its own identity and changing state**",
                "Becomes": "An entity class",
                "Parking Lot example": "A `Spot` is free or taken and a `Ticket` is open or closed"
              },
              {
                "Signal in the requirements": "**A noun that is only a value of another noun**",
                "Becomes": "A field and not a class",
                "Parking Lot example": "The license plate is a `String` on the ticket"
              },
              {
                "Signal in the requirements": "**A noun with a fixed set of kinds**",
                "Becomes": "An enum first, and a class hierarchy only if the kinds behave differently",
                "Parking Lot example": "`Size` with the values `SMALL` and `LARGE`"
              },
              {
                "Signal in the requirements": "**A verb that changes one entity's own data**",
                "Becomes": "A method on that entity",
                "Parking Lot example": "A spot marks itself taken or free"
              },
              {
                "Signal in the requirements": "**A verb that spans several entities**",
                "Becomes": "A method on the orchestrator",
                "Parking Lot example": "`park` finds a spot, creates a ticket and records it"
              },
              {
                "Signal in the requirements": "**A rule the interviewer hints may change**",
                "Becomes": "A policy object or function passed in",
                "Parking Lot example": "The fee rule"
              }
            ]}
          />
          <h3>Ownership versus reference</h3>
          <p>For every pair of entities decide which of two relationships you mean, because the answer fixes who creates, stores and deletes each object. Ask whether the child still makes sense when the parent is gone.</p>
          <ContentTable
            headers={["Relationship", "Test question", "How to model it", "Parking Lot example"]}
            rows={[
              {
                "Relationship": "**Composition (ownership)**",
                "Test question": "If the parent is deleted, does the child still make sense? No.",
                "How to model it": "The parent creates the child and holds the only reference to it",
                "Parking Lot example": "A floor owns its spots, since a spot without a floor means nothing"
              },
              {
                "Relationship": "**Association (reference)**",
                "Test question": "Does the child have a life of its own outside this relationship? Yes.",
                "How to model it": "Hold an id or a reference and never create or delete the child from here",
                "Parking Lot example": "A ticket refers to a spot, and the spot outlives the ticket"
              }
            ]}
          />
          <p>Sketch the result as one line per relationship, for example that the lot owns its spots and a ticket refers to a spot, and show it to the interviewer before coding. The sketch also tells you where the concurrency guard will go later, because the owner of a piece of data is the natural place to protect it.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Choose Patterns Only When Forced",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A pattern is a response to a symptom you can point at in code you have already written. Name the symptom out loud, then apply the smallest version of the pattern that removes it. A pattern added because it might be useful later adds classes the interviewer must read and you must finish in the remaining time.</p>
          <ContentTable
            headers={["Symptom in your code", "Pattern", "The smallest change"]}
            rows={[
              {
                "Symptom in your code": "A growing if-else or switch on a type to choose a calculation, such as fees or allocation",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link>,
                "The smallest change": "Extract an interface with one method and pass the implementation in. A plain function parameter is often enough at first."
              },
              {
                "Symptom in your code": "An object that behaves differently by phase and carries several boolean flags",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link>,
                "The smallest change": "Move each phase's behavior into its own state class and let the owner delegate to the current one"
              },
              {
                "Symptom in your code": "Callers switch on a type string only to create the right object",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link>,
                "The smallest change": "One method takes the kind and returns the object, so the switch lives in a single place"
              },
              {
                "Symptom in your code": "A constructor with many optional parameters, or half built invalid objects",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/builder" className="content-internal-link">Builder</Link>,
                "The smallest change": "Collect the fields step by step and validate once in `build`"
              },
              {
                "Symptom in your code": "Several components must react when one thing changes",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link>,
                "The smallest change": "The subject keeps a list of listeners and notifies them, so it never names concrete receivers"
              },
              {
                "Symptom in your code": "Logging, caching or discounts must be layered on an object without a subclass for every combination",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/decorator" className="content-internal-link">Decorator</Link>,
                "The smallest change": "Wrap the object in a class with the same interface that adds exactly one behavior"
              },
              {
                "Symptom in your code": "A request must pass through ordered checks and any check may stop it",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/chainofresponsibility" className="content-internal-link">Chain of Responsibility</Link>,
                "The smallest change": "Give every check the same interface and link them in order"
              },
              {
                "Symptom in your code": "Operations must be queued, undone or logged as data",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link>,
                "The smallest change": "Turn each operation into an object with `execute` and, if needed, `undo`"
              },
              {
                "Symptom in your code": "Several algorithms share one skeleton and differ in a step or two",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/templatemethod" className="content-internal-link">Template Method</Link>,
                "The smallest change": "Put the skeleton in a base class and leave the varying steps abstract"
              },
              {
                "Symptom in your code": "Leaves and groups must be treated the same, as with files and folders",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/composite" className="content-internal-link">Composite</Link>,
                "The smallest change": "One interface for both, with groups holding a list of children"
              },
              {
                "Symptom in your code": "Callers are full of null checks for a missing collaborator",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/nullobject" className="content-internal-link">Null Object</Link>,
                "The smallest change": "A do-nothing implementation of the same interface"
              },
              {
                "Symptom in your code": "Creating an object is expensive and instances can be reused, as with connections or workers",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/objectpool" className="content-internal-link">Object Pool</Link>,
                "The smallest change": "Hand out and take back instances from a bounded pool"
              },
              {
                "Symptom in your code": "The problem statement demands exactly one shared instance",
                "Pattern": <Link prefetch={false} href="/machine-coding/design-patterns/singleton" className="content-internal-link">Singleton</Link>,
                "The smallest change": "Create it once in `main` and pass it in. Use a static accessor only if the requirement truly needs one."
              }
            ]}
          />
          <p>Use the sentence form "I have this symptom, so I will extract this pattern." If you cannot finish the sentence with a symptom from your own code, leave the pattern out. One or two patterns that each remove a visible symptom read as judgment, while six patterns on a three class problem read as memorized.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "API First Design and a Thin Orchestrator",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Before writing any class body, write the public methods the outside world will call, with parameter and return types. For a parking lot that is two methods, <code>park(plate, size)</code> and <code>leave(ticketId, minutes)</code>. Writing them first forces three decisions that are expensive to change later. You decide what identifies things at the boundary, which should be an id and not an object reference. You decide how expected failures are reported, which should be an empty result for a full lot and neither an exception nor a null. You decide what the caller gets back, which here is a ticket to present later and a fee at exit.</p>
          <p>The orchestrator is the one class callers talk to. Keep it thin. It validates input, sequences the steps, takes the lock and delegates, while the rules live with the data that owns them or in an injected policy.</p>
          <ContentTable
            headers={["Concern", "Where it lives", "Why"]}
            rows={[
              {
                "Concern": "**Input checks and step order**",
                "Where it lives": "The orchestrator",
                "Why": "It is the only class that sees the whole flow"
              },
              {
                "Concern": "**A rule about one entity's own data**",
                "Where it lives": "That entity",
                "Why": "The rule stays next to the data it protects"
              },
              {
                "Concern": "**A rule that varies or may change**",
                "Where it lives": "An injected policy",
                "Why": "Changing the rule never edits the orchestrator"
              },
              {
                "Concern": "**Lookup maps and bookkeeping**",
                "Where it lives": "The orchestrator, behind its guard",
                "Why": "One owner keeps the concurrency guard simple"
              },
              {
                "Concern": "**Printing and formatting**",
                "Where it lives": "The driver",
                "Why": "Core classes stay quiet and easy to test"
              }
            ]}
          />
          <p>A quick smell test is whether the orchestrator has a method longer than about twenty lines or imports every other class. If it does, rules have leaked into it and it is turning into a god class.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "The Concurrency Checklist",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Run these four questions over every class once the core works. They turn the vague worry that the code might not be thread safe into a specific claim that you can state and then test.</p>
          <ContentTable
            headers={["Question", "What to answer", "Parking Lot answer"]}
            rows={[
              {
                "Question": "**What is shared?**",
                "What to answer": "List each mutable structure that more than one caller can reach",
                "Parking Lot answer": "The queues of free spots and the map of active tickets"
              },
              {
                "Question": "**What is the invariant?**",
                "What to answer": "One sentence that must hold after every operation",
                "Parking Lot answer": "Every spot is either free or held by exactly one active ticket"
              },
              {
                "Question": "**What is the guard?**",
                "What to answer": "The single mechanism that protects the invariant, named, with the place where it is taken",
                "Parking Lot answer": "One lock on the lot, held for the whole of `park` and of `leave`"
              },
              {
                "Question": "**Where is check-then-act?**",
                "What to answer": "Every place the code reads a condition and then acts on it in a separate step",
                "Parking Lot answer": "Reading that a queue is not empty and then taking a spot from it"
              }
            ]}
          />
          <h3>Check-then-act is where silent bugs live</h3>
          <p>Two callers can both read that one spot is free and then both take it. A guard that wraps only the read or only the write does nothing for this. The check and the act must sit inside the same critical section, or be replaced by one atomic call such as <code>putIfAbsent</code>, <code>computeIfAbsent</code> or compare and set.</p>
          <h3>Picking the primitive</h3>
          <p>Start with one lock around the orchestrator and say that finer locks come later if measurement shows contention. Reach for a dedicated primitive only when the situation matches one of these rows.</p>
          <ContentTable
            headers={["Situation", "Primitive", "Pattern page"]}
            rows={[
              {
                "Situation": "Many independent tasks, and you want to bound how many run at once",
                "Primitive": "A fixed pool of worker threads",
                "Pattern page": <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool</Link>
              },
              {
                "Situation": "Producers and consumers run at different speeds, or work must be handed from one thread to another",
                "Primitive": "A bounded queue that blocks when full or empty",
                "Pattern page": <Link prefetch={false} href="/machine-coding/design-patterns/blockingqueue" className="content-internal-link">Blocking Queue</Link>
              },
              {
                "Situation": "Reads vastly outnumber writes on one shared structure",
                "Primitive": "A lock with a shared read mode and an exclusive write mode",
                "Pattern page": <Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link>
              },
              {
                "Situation": "Code takes more than one lock and different paths take them in different orders",
                "Primitive": "One global lock order, or try-lock with back-off",
                "Pattern page": <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention</Link>
              }
            ]}
          />
          <p>Finish by saying plainly what the guard does not cover. A lock protects one process only. Across several servers the same invariant needs a database transaction, a version check, a distributed lock or an idempotency key, and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains the last of those.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Write a Driver That Proves It Works",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A driver is a main method that runs a scripted scenario against the public API and prints what happened. It is not a test framework, and it needs no assertion library. Its job is to turn the claim that the design should work into output the interviewer can read. Write it as soon as the core compiles, and run it before you describe the result.</p>
          <p>Cover the happy path first, then these three edge cases. Together they exercise the boundary, the bookkeeping and the guard.</p>
          <ContentTable
            headers={["Edge case", "What to do", "What it proves"]}
            rows={[
              {
                "Edge case": "**1. Capacity exhausted**",
                "What to do": "Ask for one more resource than exists",
                "What it proves": "The failure is a clear result that does not throw, and the state is unchanged, so later calls still work"
              },
              {
                "Edge case": "**2. Repeated or invalid operation**",
                "What to do": "Release the same thing twice, then allocate everything and count",
                "What it proves": "The second release is rejected and no duplicate free slot appeared, which the count confirms"
              },
              {
                "Edge case": "**3. Concurrent race for the last resource**",
                "What to do": "Release many threads at the same instant, all asking for a few resources",
                "What it proves": "Exactly as many calls succeed as there are resources, and each winner got a different one"
              }
            ]}
          />
          <p>A single threaded run can never reveal a missing guard, which is why the third case uses real threads released together. If time allows, comment the guard out once and run the driver again. Watching the winner count exceed the capacity proves that the test can fail, and that makes the passing run mean something.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Handling the Extension Request",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>The last question is almost always a change request, such as pricing by vehicle size or a new kind of spot. The interviewer is checking whether your design absorbs the change in one place. A design is easy to extend when each likely change has a seam, which is a single point where new behavior plugs in without editing the code around it.</p>
          <p>Show the extension in three moves. First name the seam before touching code. Then make the smallest diff that uses it. Finally run the same driver again and point out that the earlier output is unchanged.</p>
          <ContentTable
            headers={["Extension request", "Seam that absorbs it", "Where the diff lands"]}
            rows={[
              {
                "Extension request": "**Charge by the minute and by size**",
                "Seam that absorbs it": "The injected fee policy",
                "Where the diff lands": "One new function passed to the constructor, with `ParkingLot` unchanged"
              },
              {
                "Extension request": "**Add a new spot kind such as electric**",
                "Seam that absorbs it": "A free list per kind, built from whatever kinds the spots declare",
                "Where the diff lands": "A new value in the size type and the new spots in the setup, with `ParkingLot` unchanged"
              },
              {
                "Extension request": "**Accept card, cash or UPI**",
                "Seam that absorbs it": "A payment interface behind a factory",
                "Where the diff lands": "A new class and one line in the factory. This is the moment Factory becomes forced."
              },
              {
                "Extension request": "**Support several floors**",
                "Seam that absorbs it": "Ownership, since a floor can own its spots",
                "Where the diff lands": "A `Floor` class holding spots, with the lot iterating over floors. This is an entity change and you should say so."
              },
              {
                "Extension request": "**Reserve a spot in advance**",
                "Seam that absorbs it": "None in the first design",
                "Where the diff lands": "A new `Reservation` entity and a new rule inside `park`. Say plainly that this is a model change and not a plug-in."
              }
            ]}
          />
          <p>Being honest about the last two rows scores better than pretending everything is a plug-in. An interviewer who sees you identify that a request needs a model change, and then make it cleanly, learns more about your design skill than from a request that happened to fit.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Worked Example: Parking Lot Through Every Step",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>This walkthrough applies each step to the Parking Lot problem. The full design with floors, pricing, payments and a class diagram is in the <Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> article, and the skeleton at the bottom of this page is a deliberately small runnable version of the same idea.</p>
          <ContentTable
            headers={["Step", "Parking Lot decision"]}
            rows={[
              {
                "Step": "**1. Clarify**",
                "Parking Lot decision": "Ask about vehicle kinds, floors, payment, gates and concurrent entry. Agreed scope is park and leave with a ticket, two sizes that must match exactly, a fee from a rule, in-memory state and several gates calling at once. Payments and floors are out."
              },
              {
                "Step": "**2. Entities and relationships**",
                "Parking Lot decision": "The nouns are lot, floor, spot, vehicle, ticket, gate, fee and plate. Keep `Spot`, `Ticket` and the orchestrator `ParkingLot`. The plate is a field, floor and gate are out of scope and the fee is a policy. The lot owns its spots and a ticket refers to a spot."
              },
              {
                "Step": "**3. API and flow**",
                "Parking Lot decision": "`park(plate, size)` returns a ticket or nothing and `leave(ticketId, minutes)` returns the fee or nothing. Parking takes a free spot of that size, creates a ticket and records it. Leaving removes the ticket, frees its spot and computes the fee."
              },
              {
                "Step": "**4. Patterns only when forced**",
                "Parking Lot decision": "None by name in the first pass. The fee is passed in as a function, which is the lightest form of Strategy. The full article adds Strategy classes for pricing and a Factory for payments once those rules exist."
              },
              {
                "Step": "**5. Code the core**",
                "Parking Lot decision": "Write `Spot`, `Ticket` and `ParkingLot` with its two methods and nothing else. Printing stays in the driver."
              },
              {
                "Step": "**6. Concurrency pass**",
                "Parking Lot decision": "Shared state is the free queues and the active ticket map. The invariant is that each spot is free or held by one active ticket. The guard is one lock inside `park` and `leave`, and the check-then-act is the empty check followed by the removal. In the full Java article `parkVehicle` and `checkoutVehicle` are likewise `synchronized`."
              },
              {
                "Step": "**7. Driver and edge cases**",
                "Parking Lot decision": "A second large vehicle when the only large spot is taken, a repeated exit on one ticket, and twenty threads racing for two small spots."
              },
              {
                "Step": "**8. Extension**",
                "Parking Lot decision": "The interviewer asks for per-minute pricing that depends on size. Pass a different fee function, leave `ParkingLot` alone and run the driver to show a small stay of 90 minutes pays 90 and a large stay of 10 minutes pays 30."
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where It Shows Up",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>These problems reward different steps of the framework most. Practice each one with the clock running and check yourself against the step named in the second column.</p>
          <ContentTable
            headers={["Problem", "Step it stresses", "Why"]}
            rows={[
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link>,
                "Step it stresses": "Entities, ownership and the allocation guard",
                "Why": "Floors own spots, tickets refer to them, and allocation must be a single guarded step"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/07-vending-machine" className="content-internal-link">Vending Machine</Link>,
                "Step it stresses": "Choosing a pattern only when forced",
                "Why": "Behavior depends on the machine phase, so boolean flags are the symptom that forces State"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/03-elevator-system" className="content-internal-link">Elevator System</Link>,
                "Step it stresses": "Patterns and concurrency together",
                "Why": "A dispatch strategy picks the elevator and each elevator synchronizes its own state"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/04-meeting-scheduler" className="content-internal-link">Meeting Scheduler</Link>,
                "Step it stresses": "The concurrency checklist",
                "Why": "Double booking is a check-then-act race, and each room holds its own lock so rooms book in parallel"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link>,
                "Step it stresses": "The extension request",
                "Why": "Several algorithms sit behind one interface and are configured per client, so a new algorithm is a plug-in"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/09-tic-tac-toe" className="content-internal-link">Tic-Tac-Toe</Link>,
                "Step it stresses": "Entities and extensible rules",
                "Why": "A small model where win rules are strategies you can add without editing the game class"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link>,
                "Step it stresses": "API first design",
                "Why": "The public surface of get, set, delete and transactions is settled before any internals"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Common Interview Traps",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Trap", "Why", "Fix"]}
            rows={[
              {
                "Trap": "Over-engineering with patterns",
                "Why": "Extra classes eat the clock and hide the main flow, and the interviewer cannot tell which ones you needed",
                "Fix": "Name the symptom first, apply the smallest pattern, and start with a function parameter"
              },
              {
                "Trap": "A god class that validates, allocates, prices and prints",
                "Why": "It cannot be extended without editing it, and every follow-up request lands in the same file",
                "Fix": "Keep the orchestrator to sequencing and push rules to entities and injected policies"
              },
              {
                "Trap": "Skipping the driver",
                "Why": "Nothing proves the code works, and the bugs surface while the interviewer is watching",
                "Fix": "Write the driver as soon as the core compiles and print results for three edge cases"
              },
              {
                "Trap": "Silent concurrency bugs",
                "Why": "Check-then-act races give wrong answers only under load and never throw an exception",
                "Fix": "Run the four question checklist, name the guard, and prove it with threads released together"
              },
              {
                "Trap": "Coding before clarifying",
                "Why": "A wrong assumption invalidates code you have already written",
                "Fix": "Spend five minutes on the checklist and write the agreed scope at the top of the file"
              },
              {
                "Trap": "A class for every noun",
                "Why": "Plain values get promoted to classes and the model becomes heavy",
                "Fix": "Promote a noun only when it has an identity and state that changes"
              },
              {
                "Trap": "Throwing or returning null for expected failures",
                "Why": "Callers forget the null check or are surprised by an exception on a normal case such as a full lot",
                "Fix": "Return an optional or a result for expected failures and keep exceptions for programming errors"
              },
              {
                "Trap": "Working in silence",
                "Why": "The interviewer cannot give hints or credit reasoning they never hear",
                "Fix": "Narrate each decision and each time check in one sentence"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "A Runnable Skeleton That Follows the Framework",
      icon: "💻",
      content: (
        <>
          <div className="stack-md">
            <p>Each tab is the same small Parking Lot built in framework order. It has two entities, one thin orchestrator with a single guard, a fee rule passed in as a function, and a driver that covers the happy path, the three edge cases and the pricing extension. Read the driver first, because it states what the design promises.</p>
            <p>The guard differs by language for a reason. Java uses <code>synchronized</code> and Python uses a <code>Lock</code>. TypeScript relies on its single threaded event loop, which is enough here because no <code>await</code> sits between the check and the act, and so the third edge case runs as concurrent tasks instead of threads. In Java and Python the fee function is called after the lock is released, so a policy that calls back into the lot cannot deadlock it.</p>
          </div>
          <div className="stack-md">
            <CodeTabs
              tabs={[
                {
                  label: "Main.java",
                  language: "java",
                  code: `import java.util.*;
import java.util.concurrent.*;

// Scope: park and leave, exact size match, fee from a rule, in memory, many gates at once.
enum Size { SMALL, LARGE }

record Spot(String id, Size size) {}
record Ticket(String id, String plate, Spot spot) {}

// The one seam we expect to change: how a stay is priced.
interface FeePolicy { long fee(Size size, int minutes); }

// Thin orchestrator. Invariant: every spot is either free or held by exactly one active ticket.
class ParkingLot {
    private final Map<Size, Deque<Spot>> free = new EnumMap<>(Size.class);
    private final Map<String, Ticket> active = new HashMap<>();
    private final FeePolicy fees;
    private int nextTicket = 1;

    ParkingLot(List<Spot> spots, FeePolicy fees) {
        this.fees = fees;
        for (Size size : Size.values()) free.put(size, new ArrayDeque<>());
        for (Spot spot : spots) free.get(spot.size()).addLast(spot);
    }

    // Guard: the lot's monitor. The emptiness check and the removal share one critical section.
    synchronized Optional<Ticket> park(String plate, Size size) {
        Deque<Spot> queue = free.get(size);
        if (queue.isEmpty()) return Optional.empty();
        Ticket ticket = new Ticket("T" + nextTicket++, plate, queue.removeFirst());
        active.put(ticket.id(), ticket);
        return Optional.of(ticket);
    }

    // Removing the ticket is the check and the act in one step, so a repeated exit finds nothing.
    OptionalLong leave(String ticketId, int minutes) {
        Ticket ticket;
        synchronized (this) {
            ticket = active.remove(ticketId);
            if (ticket == null) return OptionalLong.empty();
            free.get(ticket.spot().size()).addLast(ticket.spot());
        }
        return OptionalLong.of(fees.fee(ticket.spot().size(), minutes));
    }
}

public class Main {
    static List<Spot> spots() {
        return List.of(new Spot("S1", Size.SMALL), new Spot("S2", Size.SMALL), new Spot("L1", Size.LARGE));
    }

    public static void main(String[] args) throws Exception {
        FeePolicy flat = (size, minutes) -> 10;
        ParkingLot lot = new ParkingLot(spots(), flat);

        Ticket first = lot.park("KA-01", Size.SMALL).orElseThrow();
        System.out.println("happy path: " + first.plate() + " parked at " + first.spot().id() + " with ticket " + first.id());
        System.out.println("happy path: exit after 90 minutes pays " + lot.leave(first.id(), 90).getAsLong());

        // Edge 1: the only large spot is taken, so the next large vehicle is refused without an exception.
        lot.park("KA-02", Size.LARGE).orElseThrow();
        System.out.println("edge 1: second large vehicle rejected: " + lot.park("KA-03", Size.LARGE).isEmpty());

        // Edge 2: exit twice with one ticket, then fill every small spot and look for a duplicate.
        Ticket again = lot.park("KA-04", Size.SMALL).orElseThrow();
        lot.leave(again.id(), 5);
        System.out.println("edge 2: repeated exit rejected: " + lot.leave(again.id(), 5).isEmpty());
        List<String> handedOut = new ArrayList<>();
        for (int i = 0; i < 3; i++) lot.park("KB-" + i, Size.SMALL).ifPresent(t -> handedOut.add(t.spot().id()));
        System.out.println("edge 2: three small vehicles tried, spots handed out: " + handedOut);

        // Edge 3: twenty threads start together and fight for two small spots.
        ParkingLot raced = new ParkingLot(spots(), flat);
        ExecutorService pool = Executors.newFixedThreadPool(20);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<Optional<Ticket>>> attempts = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            String plate = "R-" + i;
            attempts.add(pool.submit(() -> { go.await(); return raced.park(plate, Size.SMALL); }));
        }
        go.countDown();
        Set<String> won = new TreeSet<>();
        int winners = 0;
        for (Future<Optional<Ticket>> attempt : attempts) {
            Optional<Ticket> ticket = attempt.get();
            if (ticket.isPresent()) { winners++; won.add(ticket.get().spot().id()); }
        }
        pool.shutdown();
        System.out.println("edge 3: 20 threads raced for 2 small spots, winners " + winners + ", distinct spots " + won);

        // Extension: only the function passed in changes, the ParkingLot class is untouched.
        ParkingLot metered = new ParkingLot(spots(), (size, minutes) -> (size == Size.SMALL ? 1L : 3L) * minutes);
        Ticket small = metered.park("M-1", Size.SMALL).orElseThrow();
        Ticket large = metered.park("M-2", Size.LARGE).orElseThrow();
        System.out.println("extension: small 90 minutes pays " + metered.leave(small.id(), 90).getAsLong()
            + ", large 10 minutes pays " + metered.leave(large.id(), 10).getAsLong());
    }
}`
                },
                {
                  label: "main.ts",
                  language: "typescript",
                  code: `// Scope: park and leave, exact size match, fee from a rule, in memory, many gates at once.
type Size = "SMALL" | "LARGE";

interface Spot { readonly id: string; readonly size: Size }
interface Ticket { readonly id: string; readonly plate: string; readonly spot: Spot }

// The one seam we expect to change: how a stay is priced.
type FeePolicy = (size: Size, minutes: number) => number;

// Thin orchestrator. Invariant: every spot is either free or held by exactly one active ticket.
class ParkingLot {
  private readonly free = new Map<Size, Spot[]>();
  private readonly active = new Map<string, Ticket>();
  private nextTicket = 1;

  constructor(spots: Spot[], private readonly fees: FeePolicy) {
    for (const spot of spots) {
      let queue = this.free.get(spot.size);
      if (queue === undefined) {
        queue = [];
        this.free.set(spot.size, queue);
      }
      queue.push(spot);
    }
  }

  // Guard: the event loop. There is no await between the check and the act, so no other caller can interleave.
  park(plate: string, size: Size): Ticket | undefined {
    const queue = this.free.get(size);
    if (queue === undefined || queue.length === 0) return undefined;
    const spot = queue.shift() as Spot;
    const ticket: Ticket = { id: "T" + this.nextTicket++, plate, spot };
    this.active.set(ticket.id, ticket);
    return ticket;
  }

  // Removing the ticket is the check and the act in one step, so a repeated exit finds nothing.
  leave(ticketId: string, minutes: number): number | undefined {
    const ticket = this.active.get(ticketId);
    if (ticket === undefined) return undefined;
    this.active.delete(ticketId);
    this.free.get(ticket.spot.size)?.push(ticket.spot);
    return this.fees(ticket.spot.size, minutes);
  }
}

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("expected a value");
  return value;
}

const show = (items: string[]): string => "[" + items.join(", ") + "]";

async function main(): Promise<void> {
  const spots = (): Spot[] => [
    { id: "S1", size: "SMALL" },
    { id: "S2", size: "SMALL" },
    { id: "L1", size: "LARGE" },
  ];
  const flat: FeePolicy = () => 10;
  const lot = new ParkingLot(spots(), flat);

  const first = must(lot.park("KA-01", "SMALL"));
  console.log("happy path: " + first.plate + " parked at " + first.spot.id + " with ticket " + first.id);
  console.log("happy path: exit after 90 minutes pays " + must(lot.leave(first.id, 90)));

  // Edge 1: the only large spot is taken, so the next large vehicle is refused without an exception.
  must(lot.park("KA-02", "LARGE"));
  console.log("edge 1: second large vehicle rejected: " + (lot.park("KA-03", "LARGE") === undefined));

  // Edge 2: exit twice with one ticket, then fill every small spot and look for a duplicate.
  const again = must(lot.park("KA-04", "SMALL"));
  lot.leave(again.id, 5);
  console.log("edge 2: repeated exit rejected: " + (lot.leave(again.id, 5) === undefined));
  const handedOut: string[] = [];
  for (let i = 0; i < 3; i++) {
    const ticket = lot.park("KB-" + i, "SMALL");
    if (ticket !== undefined) handedOut.push(ticket.spot.id);
  }
  console.log("edge 2: three small vehicles tried, spots handed out: " + show(handedOut));

  // Edge 3: twenty tasks interleave at an await and fight for two small spots.
  const raced = new ParkingLot(spots(), flat);
  const attempts = Array.from({ length: 20 }, async (_, i) => {
    await Promise.resolve();
    return raced.park("R-" + i, "SMALL");
  });
  const results = await Promise.all(attempts);
  const won = results.filter((t): t is Ticket => t !== undefined).map((t) => t.spot.id);
  console.log("edge 3: 20 tasks raced for 2 small spots, winners " + won.length + ", distinct spots " + show(Array.from(new Set(won)).sort()));

  // Extension: only the function passed in changes, the ParkingLot class is untouched.
  const metered = new ParkingLot(spots(), (size, minutes) => (size === "SMALL" ? 1 : 3) * minutes);
  const small = must(metered.park("M-1", "SMALL"));
  const large = must(metered.park("M-2", "LARGE"));
  console.log("extension: small 90 minutes pays " + must(metered.leave(small.id, 90)) + ", large 10 minutes pays " + must(metered.leave(large.id, 10)));
}

main();`
                },
                {
                  label: "main.py",
                  language: "python",
                  code: `import threading
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Callable, Optional

# Scope: park and leave, exact size match, fee from a rule, in memory, many gates at once.


@dataclass(frozen=True)
class Spot:
    id: str
    size: str


@dataclass(frozen=True)
class Ticket:
    id: str
    plate: str
    spot: Spot


# The one seam we expect to change: how a stay is priced.
FeePolicy = Callable[[str, int], int]


class ParkingLot:
    """Thin orchestrator. Invariant: every spot is either free or held by exactly one active ticket."""

    def __init__(self, spots: list, fees: FeePolicy) -> None:
        self._free = defaultdict(deque)
        for spot in spots:
            self._free[spot.size].append(spot)
        self._active = {}
        self._fees = fees
        self._next_ticket = 1
        self._lock = threading.Lock()

    def park(self, plate: str, size: str) -> Optional[Ticket]:
        # Guard: one lock. The emptiness check and the removal share one critical section.
        with self._lock:
            queue = self._free[size]
            if not queue:
                return None
            ticket = Ticket("T" + str(self._next_ticket), plate, queue.popleft())
            self._next_ticket += 1
            self._active[ticket.id] = ticket
            return ticket

    def leave(self, ticket_id: str, minutes: int) -> Optional[int]:
        # Removing the ticket is the check and the act in one step, so a repeated exit finds nothing.
        with self._lock:
            ticket = self._active.pop(ticket_id, None)
            if ticket is None:
                return None
            self._free[ticket.spot.size].append(ticket.spot)
        return self._fees(ticket.spot.size, minutes)


def spots() -> list:
    return [Spot("S1", "SMALL"), Spot("S2", "SMALL"), Spot("L1", "LARGE")]


def main() -> None:
    def flat(size: str, minutes: int) -> int:
        return 10

    lot = ParkingLot(spots(), flat)

    first = lot.park("KA-01", "SMALL")
    print("happy path: " + first.plate + " parked at " + first.spot.id + " with ticket " + first.id)
    print("happy path: exit after 90 minutes pays " + str(lot.leave(first.id, 90)))

    # Edge 1: the only large spot is taken, so the next large vehicle is refused without an exception.
    lot.park("KA-02", "LARGE")
    print("edge 1: second large vehicle rejected: " + str(lot.park("KA-03", "LARGE") is None).lower())

    # Edge 2: exit twice with one ticket, then fill every small spot and look for a duplicate.
    again = lot.park("KA-04", "SMALL")
    lot.leave(again.id, 5)
    print("edge 2: repeated exit rejected: " + str(lot.leave(again.id, 5) is None).lower())
    handed_out = []
    for i in range(3):
        ticket = lot.park("KB-" + str(i), "SMALL")
        if ticket is not None:
            handed_out.append(ticket.spot.id)
    print("edge 2: three small vehicles tried, spots handed out: [" + ", ".join(handed_out) + "]")

    # Edge 3: twenty threads start together and fight for two small spots.
    raced = ParkingLot(spots(), flat)
    barrier = threading.Barrier(20)

    def attempt(i: int) -> Optional[Ticket]:
        barrier.wait()
        return raced.park("R-" + str(i), "SMALL")

    with ThreadPoolExecutor(max_workers=20) as pool:
        results = list(pool.map(attempt, range(20)))
    won = sorted({t.spot.id for t in results if t is not None})
    winners = sum(1 for t in results if t is not None)
    print("edge 3: 20 threads raced for 2 small spots, winners " + str(winners) + ", distinct spots [" + ", ".join(won) + "]")

    # Extension: only the function passed in changes, the ParkingLot class is untouched.
    def per_minute(size: str, minutes: int) -> int:
        return (1 if size == "SMALL" else 3) * minutes

    metered = ParkingLot(spots(), per_minute)
    small = metered.park("M-1", "SMALL")
    large = metered.park("M-2", "LARGE")
    print("extension: small 90 minutes pays " + str(metered.leave(small.id, 90))
          + ", large 10 minutes pays " + str(metered.leave(large.id, 10)))


if __name__ == "__main__":
    main()`
                },
              ]}
            />
          </div>
        </>
      ),
    },
  ],
};

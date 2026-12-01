import * as pattern_abstractfactory from "./abstractfactory";
import * as pattern_adapter from "./adapter";
import * as pattern_bridge from "./bridge";
import * as pattern_builder from "./builder";
import * as pattern_chainofresponsibility from "./chainofresponsibility";
import * as pattern_command from "./command";
import * as pattern_composite from "./composite";
import * as pattern_decorator from "./decorator";
import * as pattern_dependencyinversion from "./dependencyinversion";
import * as pattern_facade from "./facade";
import * as pattern_factory from "./factory";
import * as pattern_flyweight from "./flyweight";
import * as pattern_interfacesegregation from "./interfacesegregation";
import * as pattern_interpreter from "./interpreter";
import * as pattern_iterator from "./iterator";
import * as pattern_liskovsubstitution from "./liskovsubstitution";
import * as pattern_mediator from "./mediator";
import * as pattern_memento from "./memento";
import * as pattern_mvc from "./mvc";
import * as pattern_nullobject from "./nullobject";
import * as pattern_objectpool from "./objectpool";
import * as pattern_observer from "./observer";
import * as pattern_openclosed from "./openclosed";
import * as pattern_prototype from "./prototype";
import * as pattern_proxy from "./proxy";
import * as pattern_singleresponsibility from "./singleresponsibility";
import * as pattern_singleton from "./singleton";
import * as pattern_state from "./state";
import * as pattern_strategy from "./strategy";
import * as pattern_templatemethod from "./templatemethod";
import * as pattern_visitor from "./visitor";
import * as pattern_threadpool from "./threadpool";
import * as pattern_blockingqueue from "./blockingqueue";
import * as pattern_readwritelock from "./readwritelock";
import * as pattern_deadlockavoidance from "./deadlockavoidance";
import * as pattern_lldinterviewframework from "./lldinterviewframework";
import type { ProblemContent } from "@/content/content-types";

const registry = new Map<string, { title: string, summary: string, content: ProblemContent }>();

registry.set("abstractfactory", pattern_abstractfactory);
registry.set("adapter", pattern_adapter);
registry.set("bridge", pattern_bridge);
registry.set("builder", pattern_builder);
registry.set("chainofresponsibility", pattern_chainofresponsibility);
registry.set("command", pattern_command);
registry.set("composite", pattern_composite);
registry.set("decorator", pattern_decorator);
registry.set("dependencyinversion", pattern_dependencyinversion);
registry.set("facade", pattern_facade);
registry.set("factory", pattern_factory);
registry.set("flyweight", pattern_flyweight);
registry.set("interfacesegregation", pattern_interfacesegregation);
registry.set("interpreter", pattern_interpreter);
registry.set("iterator", pattern_iterator);
registry.set("liskovsubstitution", pattern_liskovsubstitution);
registry.set("mediator", pattern_mediator);
registry.set("memento", pattern_memento);
registry.set("mvc", pattern_mvc);
registry.set("nullobject", pattern_nullobject);
registry.set("objectpool", pattern_objectpool);
registry.set("observer", pattern_observer);
registry.set("openclosed", pattern_openclosed);
registry.set("prototype", pattern_prototype);
registry.set("proxy", pattern_proxy);
registry.set("singleresponsibility", pattern_singleresponsibility);
registry.set("singleton", pattern_singleton);
registry.set("state", pattern_state);
registry.set("strategy", pattern_strategy);
registry.set("templatemethod", pattern_templatemethod);
registry.set("visitor", pattern_visitor);
registry.set("threadpool", pattern_threadpool);
registry.set("blockingqueue", pattern_blockingqueue);
registry.set("readwritelock", pattern_readwritelock);
registry.set("deadlockavoidance", pattern_deadlockavoidance);
registry.set("lldinterviewframework", pattern_lldinterviewframework);

export function getPattern(slug: string) {
  return registry.get(slug);
}

export function getAllPatterns() {
  return Array.from(registry.entries()).map(([slug, data]) => ({ slug, ...data }));
}

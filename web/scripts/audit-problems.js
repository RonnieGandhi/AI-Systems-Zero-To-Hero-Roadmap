const fs = require('fs');
const path = require('path');

const problemsDir = 'c:\\Users\\Ronnie R Gandhi\\Documents\\HLD-Prep\\web\\content\\machine-coding\\problems';

// Curated list of known patterns and the code tokens they correspond to
const PATTERN_KEYWORDS = {
  'singleton': ['instance', 'getinstance', 'holder', 'static final', 'thread-safe singleton'],
  'factory': ['factory', 'create', 'builder'],
  'builder': ['builder', 'build'],
  'observer': ['observer', 'subscribe', 'listener', 'notify', 'register', 'event'],
  'strategy': ['strategy', 'policy', 'algorithm'],
  'state': ['state', 'context', 'transition'],
  'command': ['command', 'execute', 'action', 'undo'],
  'chain of responsibility': ['chain', 'next', 'handler', 'resolve'],
  'memento': ['memento', 'save', 'restore', 'snapshot', 'state', 'manifest'],
  'mediator': ['mediator', 'broker', 'coordinate', 'registry'],
  'proxy': ['proxy', 'delegate', 'virtual', 'lazy'],
  'decorator': ['decorator', 'wrapper', 'extend'],
  'adapter': ['adapter', 'convert', 'target'],
  'facade': ['facade', 'simplify', 'unified'],
  'composite': ['composite', 'component', 'child', 'children', 'leaf'],
  'flyweight': ['flyweight', 'cache', 'pool', 'factory', 'share'],
  'template method': ['template', 'abstract', 'steps'],
  'iterator': ['iterator', 'next', 'hasnext']
};

const CONCURRENCY_KEYWORDS = ['concurrency', 'thread-safe', 'synchroniz', 'lock', 'mutex', 'concurrent', 'atomic', 'volatile', 'semaphore', 'reentrant'];

function auditFiles() {
  const files = fs.readdirSync(problemsDir).filter(f => f.endsWith('.tsx') && f !== 'registry.ts');
  const report = [];

  for (const file of files) {
    const filePath = path.join(problemsDir, file);
    const content = fs.readFileSync(filePath, 'utf8');

    // Extract code blocks
    const javaMatch = content.match(/const javaCode = `([\s\S]*?)`;/);
    const pythonMatch = content.match(/const pythonCode = `([\s\S]*?)`;/);

    const javaCode = javaMatch ? javaMatch[1] : '';
    const pythonCode = pythonMatch ? pythonMatch[1] : '';

    const lowercaseJava = javaCode.toLowerCase();
    const lowercasePython = pythonCode.toLowerCase();

    // Check if code block exists
    if (!javaCode || !pythonCode) {
      report.push({
        file,
        status: 'WARNING',
        message: 'Missing or unparseable Java/Python code blocks.'
      });
      continue;
    }

    // Extract text sections to find mentioned design patterns & concurrency
    const lowercaseContent = content.toLowerCase();

    // 1. Audit Design Patterns
    const detectedPatterns = [];
    const missingPatterns = [];
    for (const [pattern, tokens] of Object.entries(PATTERN_KEYWORDS)) {
      if (lowercaseContent.includes(pattern)) {
        // Pattern mentioned in content text! Let's check if code implements any of its signature tokens
        const hasJava = tokens.some(t => lowercaseJava.includes(t));
        const hasPython = tokens.some(t => lowercasePython.includes(t));

        if (hasJava || hasPython) {
          detectedPatterns.push(pattern);
        } else {
          missingPatterns.push(pattern);
        }
      }
    }

    // 2. Audit Concurrency & Thread Safety claims
    const mentionsConcurrency = CONCURRENCY_KEYWORDS.some(k => lowercaseContent.includes(k));
    let concurrencyImplemented = false;
    let concurrencyIssues = [];

    if (mentionsConcurrency) {
      // Check if java implements concurrent primitives or synchronization
      const hasJavaLocks = lowercaseJava.includes('synchronized') || 
                           lowercaseJava.includes('concurrent') || 
                           lowercaseJava.includes('lock') || 
                           lowercaseJava.includes('atomic') ||
                           lowercaseJava.includes('volatile');
      
      const hasPythonLocks = lowercasePython.includes('lock') || 
                             lowercasePython.includes('thread') || 
                             lowercasePython.includes('atomic') ||
                             lowercasePython.includes('queue');

      if (hasJavaLocks || hasPythonLocks) {
        concurrencyImplemented = true;
      } else {
        concurrencyIssues.push('Mentions thread safety or concurrency in text, but code does not appear to use synchronization, locks, or concurrent structures.');
      }
    }

    // Determine status
    let status = 'PASSED';
    let messages = [];

    if (missingPatterns.length > 0) {
      status = 'INSPECT';
      messages.push(`Mentioned patterns missing in code tokens: [${missingPatterns.join(', ')}]`);
    }

    if (concurrencyIssues.length > 0) {
      status = 'INSPECT';
      messages.push(...concurrencyIssues);
    }

    report.push({
      file,
      status,
      title: file.substring(3, file.length - 4).replace(/-/g, ' ').toUpperCase(),
      patternsMentioned: Object.keys(PATTERN_KEYWORDS).filter(p => lowercaseContent.includes(p)),
      patternsVerified: detectedPatterns,
      concurrencyMentioned: mentionsConcurrency,
      concurrencyImplemented,
      messages
    });
  }

  // Write report to scratch
  const reportPath = 'c:\\Users\\Ronnie R Gandhi\\.gemini\\antigravity-ide\\brain\\498eae8e-33c9-4e08-becf-df0783caf368\\audit_report.json';
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  // Print high-level overview
  const inspectFiles = report.filter(r => r.status === 'INSPECT');
  const warningFiles = report.filter(r => r.status === 'WARNING');
  const passedFiles = report.filter(r => r.status === 'PASSED');

  console.log('=== PROGRAMMATIC ARCHITECTURE AUDIT REPORT ===');
  console.log(`Passed: ${passedFiles.length}`);
  console.log(`Requires Inspection: ${inspectFiles.length}`);
  console.log(`Warnings (Parse issues): ${warningFiles.length}`);
  console.log(`Total problems: ${report.length}`);

  if (inspectFiles.length > 0) {
    console.log('\n--- SAMPLE INSPECTIONS NEEDED ---');
    inspectFiles.slice(0, 10).forEach(r => {
      console.log(`File: ${r.file} (${r.title})`);
      r.messages.forEach(m => console.log(`  - ${m}`));
    });
  }
}

auditFiles();

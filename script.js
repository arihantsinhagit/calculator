/*
  NeoCalc — script.js
  - Safe expression evaluation via a tokenizer + shunting-yard -> RPN evaluator.
  - Supports functions: sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, ln, log, sqrt, exp, pow10, fact, 1/x, ^, %, pi, e
  - Degrees/Radians toggle: if DEG (default), trig input interpreted in degrees; toggle checkbox switches RAD mode.
  - Memory: M+, M-, MR, MC
  - History: last 5 calculations clickable
  - Keyboard support
*/

// ---------- State ----------
const state = {
  expr: '',          // current expression string (user-facing, not direct JS)
  memory: 0,
  history: [],       // {expr, result}
  lastAnswer: null,
  radians: false,    // false = degrees
};

// ---------- DOM ----------
const exprEl = document.getElementById('expr');
const resultEl = document.getElementById('result');
const screen = document.getElementById('screen');
const memoryDot = document.getElementById('memoryDot');
const historyList = document.getElementById('historyList');
const angleToggle = document.getElementById('angleToggle');

// ---------- Util helpers ----------
const isDigit = ch => /\d/.test(ch);
const isLetter = ch => /[a-zA-Z]/.test(ch);
const trim = s => s.trim();

function formatNumber(n) {
  if (n === Infinity) return "∞";
  if (Number.isNaN(n)) return "Error";
  // use locale formatting but keep precision
  const abs = Math.abs(n);
  if (abs !== 0 && (abs < 1e-6 || abs > 1e12)) {
    return n.toExponential(10).replace(/(?:\.0+|(\.\d+?)0+)e/, '$1e');
  }
  // round to sensible precision
  return Number.isFinite(n) ? Number(Math.round((n + Number.EPSILON) * 1e12) / 1e12).toLocaleString() : String(n);
}

// factorial for non-negative integers (limit to avoid huge numbers)
function factorial(n) {
  if (n < 0) throw new Error("Factorial domain");
  if (!Number.isInteger(n)) throw new Error("Factorial only for integers");
  if (n > 170) throw new Error("Overflow");
  let f = 1;
  for (let i=2;i<=n;i++) f *= i;
  return f;
}

// ---------- Tokenizer ----------
function tokenize(input) {
  // Replace unicode characters like 'π' and '×' with tokens
  input = input.replace(/×/g, '*').replace(/÷/g, '/').replace(/–/g, '-').replace(/×/g, '*');
  // handle pi and e literals
  input = input.replace(/π/g, 'pi');
  // allow x² shorthand '^2'
  input = input.replace(/\^2/g, '^2');
  const tokens = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i];
    if (c === ' ') { i++; continue; }
    if (c === ',' ) { i++; continue; } // ignore commas
    if (/[0-9.]/.test(c)) {
      let num = c; i++;
      while (i < input.length && /[0-9.]/.test(input[i])) { num += input[i]; i++; }
      tokens.push({type:'number', value: parseFloat(num)});
      continue;
    }
    if (isLetter(c)) {
      let name = c; i++;
      while (i < input.length && (isLetter(input[i]) || /[0-9]/.test(input[i]))) { name += input[i]; i++; }
      // functions or variables
      tokens.push({type:'name', value: name});
      continue;
    }
    // operators & parentheses
    if ('+-*/^%()'.includes(c)) { tokens.push({type:'op', value: c}); i++; continue; }
    // fallback: single char
    tokens.push({type:'op', value: c}); i++;
  }
  return tokens;
}

// ---------- Shunting-yard to RPN ----------
const OPS = {
  '+': {prec:2, assoc:'L'},
  '-': {prec:2, assoc:'L'},
  '*': {prec:3, assoc:'L'},
  '/': {prec:3, assoc:'L'},
  '%': {prec:3, assoc:'L'},
  '^': {prec:4, assoc:'R'},
};

function toRPN(tokens) {
  const output = [];
  const stack = [];
  for (let i=0;i<tokens.length;i++) {
    const t = tokens[i];
    if (t.type === 'number') {
      output.push(t);
    } else if (t.type === 'name') {
      // function or constant or variable
      const name = t.value.toLowerCase();
      // treat negative sign as unary when necessary — will be handled during evaluation
      stack.push({type:'func', value:name});
    } else if (t.type === 'op') {
      const v = t.value;
      if (v === '(') {
        stack.push(t);
      } else if (v === ')') {
        // pop until '('
        while (stack.length && stack[stack.length-1].value !== '(') {
          output.push(stack.pop());
        }
        if (stack.length === 0) throw new Error("Mismatched parentheses");
        stack.pop(); // remove '('
        // if function on top, pop it
        if (stack.length && stack[stack.length-1].type === 'func') output.push(stack.pop());
      } else {
        // operator
        const o1 = OPS[v];
        if (!o1) throw new Error("Unknown operator: " + v);
        while (stack.length) {
          const top = stack[stack.length-1];
          if (top.type === 'op' || (top.type === 'func' && false)) {
            const o2 = OPS[top.value];
            if (!o2) break;
            if ((o1.assoc === 'L' && o1.prec <= o2.prec) || (o1.assoc === 'R' && o1.prec < o2.prec)) {
              output.push(stack.pop());
              continue;
            }
          }
          break;
        }
        stack.push(t);
      }
    } else {
      throw new Error("Unknown token type");
    }
  }
  while (stack.length) {
    const t = stack.pop();
    if (t.value === '(' || t.value === ')') throw new Error("Mismatched parentheses");
    output.push(t);
  }
  return output;
}

// ---------- RPN Evaluator ----------
function applyFunction(name, arg) {
  name = name.toLowerCase();
  const degToRad = (d) => (d * Math.PI) / 180;
  const radToDeg = (r) => (r * 180) / Math.PI;
  const angleMode = state.radians; // true = radians
  switch (name) {
    case 'pi': return Math.PI;
    case 'e': return Math.E;
    case 'sin':
      return Math.sin(angleMode ? arg : degToRad(arg));
    case 'cos':
      return Math.cos(angleMode ? arg : degToRad(arg));
    case 'tan':
      return Math.tan(angleMode ? arg : degToRad(arg));
    case 'asin':
      return angleMode ? Math.asin(arg) : radToDeg(Math.asin(arg));
    case 'acos':
      return angleMode ? Math.acos(arg) : radToDeg(Math.acos(arg));
    case 'atan':
      return angleMode ? Math.atan(arg) : radToDeg(Math.atan(arg));
    case 'sinh': return Math.sinh(arg);
    case 'cosh': return Math.cosh(arg);
    case 'tanh': return Math.tanh(arg);
    case 'sqrt': return Math.sqrt(arg);
    case 'ln': return Math.log(arg);
    case 'log': return Math.log10 ? Math.log10(arg) : Math.log(arg) / Math.LN10;
    case 'exp': return Math.exp(arg);
    case 'pow10': return Math.pow(10, arg);
    case 'fact': return factorial(arg);
    default:
      throw new Error("Unknown function: " + name);
  }
}

function evaluateRPN(rpn) {
  const stack = [];
  for (let i=0;i<rpn.length;i++) {
    const t = rpn[i];
    if (t.type === 'number') {
      stack.push(t.value);
    } else if (t.type === 'func') {
      // function may consume one argument
      const name = t.value;
      if (['pi','e'].includes(name)) {
        stack.push(applyFunction(name));
        continue;
      }
      if (stack.length < 1) throw new Error("Missing argument for " + name);
      const a = stack.pop();
      const res = applyFunction(name, a);
      stack.push(res);
    } else if (t.type === 'op') {
      const op = t.value;
      if (op === '%') {
        if (stack.length < 1) throw new Error("Missing operand for %");
        stack.push( stack.pop() / 100 );
        continue;
      }
      if (stack.length < 2) throw new Error("Missing operands for " + op);
      const b = stack.pop();
      const a = stack.pop();
      let out;
      switch (op) {
        case '+': out = a + b; break;
        case '-': out = a - b; break;
        case '*': out = a * b; break;
        case '/':
          if (b === 0) throw new Error("Division by zero");
          out = a / b; break;
        case '^': out = Math.pow(a, b); break;
        default: throw new Error("Unknown op " + op);
      }
      stack.push(out);
    } else {
      throw new Error("Unhandled token in RPN");
    }
  }
  if (stack.length !== 1) throw new Error("Invalid expression");
  return stack[0];
}

// ---------- Public evaluate function ----------
function safeEvaluate(input) {
  // Basic sanitization: only allow numbers, letters, parentheses and ops
  if (!input || input.trim() === '') throw new Error("Empty expression");
  // Preprocessing:
  // Replace repeated unary minus hacks and handle implicit multiplication like ")(" or "2pi" or "2sin"
  // Add explicit multiplication between: number and name, number and '(' , ')' and number or name
  input = input.replace(/\s+/g, '');
  // Insert explicit multiplication: 2pi -> 2*pi, 2( -> 2*( , )2 -> )*2 , )sin -> )*sin
  input = input.replace(/(\d)(pi|e|[a-zA-Z(])/g, '$1*$2');
  input = input.replace(/(\))(\d|[a-zA-Z(])/g, '$1*$2');
  // Handle 'x²' shorthand previously translated to '^2' by html; keep as is.

  const tokens = tokenize(input);
  // Convert unary minus: transform pattern [op or ( start ] - number OR function into (0 - number)
  const tokens2 = [];
  for (let i=0;i<tokens.length;i++) {
    const t = tokens[i];
    if (t.type === 'op' && t.value === '-' ) {
      const prev = tokens2[tokens2.length - 1];
      if (!prev || (prev.type === 'op' && prev.value !== ')') ) {
        // unary minus
        // convert to (0 - <next>)
        tokens2.push({type:'number', value:0});
        tokens2.push({type:'op', value:'-'});
        continue;
      }
    }
    tokens2.push(t);
  }
  const rpn = toRPN(tokens2);
  const out = evaluateRPN(rpn);
  return out;
}

// ---------- UI update helpers ----------
function render() {
  exprEl.textContent = state.expr || '0';
  resultEl.textContent = state.lastAnswer !== null ? formatNumber(state.lastAnswer) : '';
  memoryDot.classList.toggle('active', !!state.memory);
  renderHistory();
}

function pushHistory(expr, result) {
  state.history.unshift({expr, result});
  if (state.history.length > 5) state.history.pop();
  renderHistory();
}

function renderHistory() {
  historyList.innerHTML = '';
  for (const item of state.history) {
    const el = document.createElement('div');
    el.className = 'item';
    el.textContent = `${item.expr} = ${formatNumber(item.result)}`;
    el.title = 'Click to insert';
    el.addEventListener('click', () => {
      state.expr = item.expr;
      state.lastAnswer = item.result;
      render();
    });
    historyList.appendChild(el);
  }
}

// ---------- Action handlers ----------
function insertText(txt) {
  // simple insertion of a token-friendly string
  // map special tokens
  if (txt === 'pi') txt = 'pi';
  if (txt === 'e') txt = 'e';
  state.expr = state.expr === '0' ? txt : (state.expr + txt);
  render();
}
function setExpr(s) { state.expr = s; render(); }

function backspace() {
  state.expr = state.expr.slice(0, -1);
  render();
}
function clearEntry() {
  state.expr = '';
  state.lastAnswer = null;
  render();
}
function allClear() {
  state.expr = '';
  state.lastAnswer = null;
  state.memory = 0;
  state.history = [];
  render();
}

function toggleSign() {
  // Try to toggle sign of the last number token
  if (!state.expr) return;
  // basic approach: if expr ends with a number, replace last number by (0-number) or prefix '-'
  const m = state.expr.match(/(-?\d+(\.\d+)?)$/);
  if (m) {
    const num = m[0];
    if (num.startsWith('-')) {
      state.expr = state.expr.slice(0, -num.length) + num.slice(1);
    } else {
      state.expr = state.expr.slice(0, -num.length) + '-' + num;
    }
  } else {
    // if not a number, prepend '-' to expression
    state.expr = '-' + state.expr;
  }
  render();
}

function evaluateExpression() {
  try {
    const result = safeEvaluate(state.expr);
    state.lastAnswer = result;
    pushHistory(state.expr, result);
    render();
  } catch (err) {
    state.lastAnswer = null;
    resultEl.textContent = "Error: " + err.message;
    console.warn(err);
  }
}

// ---------- Memory functions ----------
function memClear() { state.memory = 0; render(); }
function memRecall() { state.expr = (state.expr || '') + state.memory.toString(); render(); }
function memAdd() {
  try {
    const val = safeEvaluate(state.expr || String(state.memory));
    state.memory = (state.memory || 0) + val;
    render();
  } catch (e) { resultEl.textContent = "Memory Error"; }
}
function memSub() {
  try {
    const val = safeEvaluate(state.expr || String(state.memory));
    state.memory = (state.memory || 0) - val;
    render();
  } catch (e) { resultEl.textContent = "Memory Error"; }
}

// ---------- Button wiring ----------
document.querySelectorAll('.kbd .btn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    const v = btn.getAttribute('data-value');
    const a = btn.getAttribute('data-action');
    if (a) {
      switch(a) {
        case 'back': backspace(); break;
        case 'ac': allClear(); break;
        case 'equals': evaluateExpression(); break;
        case 'mc': memClear(); break;
        case 'mr': memRecall(); break;
        case 'mplus': memAdd(); break;
        case 'mminus': memSub(); break;
        case 'neg': toggleSign(); break;
        case 'dot': insertText('.'); break;
        default: console.log('action', a);
      }
      return;
    }
    if (v) {
      // handle special shorthands from markup:
      if (v === '^2') {
        insertText('^2');
      } else if (v === '1/x') {
        // insert reciprocal function: (1/(
        insertText('(1/(');
      } else if (v === 'fact(') {
        insertText('fact(');
      } else {
        insertText(v);
      }
    }
  });
});

// angle toggle
angleToggle.addEventListener('change', (e) => {
  state.radians = e.target.checked;
  render();
});

// keyboard support
window.addEventListener('keydown', (ev) => {
  if (ev.key >= '0' && ev.key <= '9') { insertText(ev.key); ev.preventDefault(); return; }
  if (ev.key === 'Enter') { evaluateExpression(); ev.preventDefault(); return; }
  if (ev.key === 'Backspace') { backspace(); ev.preventDefault(); return; }
  if (ev.key === 'Escape') { allClear(); ev.preventDefault(); return; }
  if ('+-*/^%().'.includes(ev.key)) { insertText(ev.key); ev.preventDefault(); return; }
  if (ev.key === ',') { insertText('.'); ev.preventDefault(); return; }
  // quick function keys: s => sin(, c=>cos(, t=>tan(
  if (ev.key.toLowerCase() === 's') { insertText('sin('); ev.preventDefault(); return; }
  if (ev.key.toLowerCase() === 'c') { insertText('cos('); ev.preventDefault(); return; }
  if (ev.key.toLowerCase() === 't') { insertText('tan('); ev.preventDefault(); return; }
});

// initial render
render();

// expose some debugging on window if needed
window.NeoCalc = {
  state,
  evaluate: (expr) => { state.expr = expr; evaluateExpression(); return state.lastAnswer; }
};

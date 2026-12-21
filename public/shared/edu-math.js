/**
 * Starlight EDU — Safe Formula Parser & Number Checker (edu-math.js)
 *
 * Published later at /shared/edu-math.js.
 * Shared by Starlight Educator and Starlight Live.
 * Never uses eval or new Function.
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.StarlightEduMath = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX_EXPR_LENGTH = 200;
  const MAX_DEPTH = 20;

  const CONSTANTS = {
    pi: Math.PI,
    e: Math.E,
  };

  const FUNCTIONS = {
    sqrt: (x) => Math.sqrt(x),
    abs: (x) => Math.abs(x),
    exp: (x) => Math.exp(x),
    ln: (x) => Math.log(x),
    log: (x) => Math.log10(x),
    sin: (x, angles) => Math.sin(angles === "rad" ? x : (x * Math.PI) / 180),
    cos: (x, angles) => Math.cos(angles === "rad" ? x : (x * Math.PI) / 180),
    tan: (x, angles) => Math.tan(angles === "rad" ? x : (x * Math.PI) / 180),
    asin: (x, angles) => {
      const r = Math.asin(x);
      return angles === "rad" ? r : (r * 180) / Math.PI;
    },
    acos: (x, angles) => {
      const r = Math.acos(x);
      return angles === "rad" ? r : (r * 180) / Math.PI;
    },
    atan: (x, angles) => {
      const r = Math.atan(x);
      return angles === "rad" ? r : (r * 180) / Math.PI;
    },
  };

  function isAlpha(ch) {
    return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
  }

  function isDigit(ch) {
    return ch >= "0" && ch <= "9";
  }

  function isIdentPart(ch) {
    return isAlpha(ch) || isDigit(ch) || ch === "_";
  }

  function tokenize(src) {
    if (typeof src !== "string") {
      throw new Error("Formula must be text.");
    }
    const text = src.trim();
    if (!text) {
      throw new Error("Formula is empty.");
    }
    if (text.length > MAX_EXPR_LENGTH) {
      throw new Error("Formula is too long (max 200 characters).");
    }

    const tokens = [];
    let i = 0;
    const len = text.length;

    while (i < len) {
      const ch = text[i];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        i++;
        continue;
      }

      if (isDigit(ch) || (ch === "." && i + 1 < len && isDigit(text[i + 1]))) {
        let j = i;
        let seenDot = false;
        while (j < len && (isDigit(text[j]) || text[j] === ".")) {
          if (text[j] === ".") {
            if (seenDot) throw new Error("Invalid number.");
            seenDot = true;
          }
          j++;
        }
        if (j < len && (text[j] === "e" || text[j] === "E")) {
          let k = j + 1;
          if (k < len && (text[k] === "+" || text[k] === "-")) k++;
          let expDigits = 0;
          while (k < len && isDigit(text[k])) {
            k++;
            expDigits++;
          }
          if (expDigits === 0) throw new Error("Invalid exponent.");
          j = k;
        }
        const numStr = text.slice(i, j);
        const val = Number(numStr);
        if (!Number.isFinite(val)) throw new Error("Invalid number.");
        tokens.push({ type: "num", value: val });
        i = j;
        continue;
      }

      if (isAlpha(ch)) {
        let j = i + 1;
        while (j < len && isIdentPart(text[j])) j++;
        tokens.push({ type: "ident", value: text.slice(i, j) });
        i = j;
        continue;
      }

      if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
        tokens.push({ type: "op", value: ch });
        i++;
        continue;
      }

      if (ch === "(" || ch === ")") {
        tokens.push({ type: "paren", value: ch });
        i++;
        continue;
      }

      throw new Error("Unexpected character: " + ch);
    }

    return tokens;
  }

  function parse(src) {
    const tokens = tokenize(src);
    let pos = 0;
    let depth = 0;

    function peek() {
      return pos < tokens.length ? tokens[pos] : null;
    }

    function consume() {
      return tokens[pos++];
    }

    function enter() {
      depth++;
      if (depth > MAX_DEPTH) {
        throw new Error("Formula is nested too deeply.");
      }
    }

    function leave() {
      depth--;
    }

    // expr := term (('+' | '-') term)*
    function parseExpr() {
      let node = parseTerm();
      while (true) {
        const tok = peek();
        if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
          consume();
          const right = parseTerm();
          node = { type: "bin", op: tok.value, left: node, right };
        } else {
          break;
        }
      }
      return node;
    }

    // term := unary (('*' | '/') unary)*
    function parseTerm() {
      let node = parseUnary();
      while (true) {
        const tok = peek();
        if (tok && tok.type === "op" && (tok.value === "*" || tok.value === "/")) {
          consume();
          const right = parseUnary();
          node = { type: "bin", op: tok.value, left: node, right };
        } else {
          break;
        }
      }
      return node;
    }

    // unary := '-' unary | power
    // Note: '-' binds looser than '^', so -2^2 parses as -(2^2) = -4.
    function parseUnary() {
      const tok = peek();
      if (tok && tok.type === "op" && tok.value === "-") {
        consume();
        enter();
        const arg = parseUnary();
        leave();
        return { type: "neg", arg };
      }
      return parsePower();
    }

    // power := primary ('^' unary)?   (right-associative: 2^3^2 = 2^(3^2) = 512)
    function parsePower() {
      const base = parsePrimary();
      const tok = peek();
      if (tok && tok.type === "op" && tok.value === "^") {
        consume();
        enter();
        const exp = parseUnary();
        leave();
        return { type: "bin", op: "^", left: base, right: exp };
      }
      return base;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) {
        throw new Error("Unexpected end of formula.");
      }

      if (tok.type === "num") {
        consume();
        return { type: "num", value: tok.value };
      }

      if (tok.type === "paren" && tok.value === "(") {
        consume();
        enter();
        const node = parseExpr();
        leave();
        const close = peek();
        if (!close || close.type !== "paren" || close.value !== ")") {
          throw new Error("Missing closing parenthesis.");
        }
        consume();
        return node;
      }

      if (tok.type === "ident") {
        consume();
        const name = tok.value;
        const next = peek();
        if (next && next.type === "paren" && next.value === "(") {
          if (!Object.prototype.hasOwnProperty.call(FUNCTIONS, name)) {
            throw new Error("Unknown function: " + name);
          }
          consume(); // '('
          enter();
          const arg = parseExpr();
          leave();
          const close = peek();
          if (!close || close.type !== "paren" || close.value !== ")") {
            throw new Error("Missing closing parenthesis.");
          }
          consume(); // ')'
          return { type: "call", name, arg };
        }
        if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) {
          return { type: "num", value: CONSTANTS[name] };
        }
        return { type: "var", name };
      }

      throw new Error("Unexpected token: " + tok.value);
    }

    const tree = parseExpr();
    if (pos < tokens.length) {
      throw new Error("Unexpected token: " + tokens[pos].value);
    }
    return tree;
  }

  function names(tree) {
    const found = [];
    const seen = Object.create(null);

    function walk(node) {
      if (!node || typeof node !== "object") return;
      if (node.type === "var") {
        if (!seen[node.name]) {
          seen[node.name] = true;
          found.push(node.name);
        }
      } else if (node.type === "neg" || node.type === "call") {
        walk(node.arg);
      } else if (node.type === "bin") {
        walk(node.left);
        walk(node.right);
      }
    }

    walk(tree);
    return found;
  }

  function evaluate(tree, vars, options) {
    const opts = options && typeof options === "object" ? options : {};
    const angles = opts.angles === "rad" ? "rad" : "deg";
    const env = vars && typeof vars === "object" ? vars : {};

    function evalNode(node) {
      if (!node || typeof node !== "object") {
        throw new Error("Invalid formula tree.");
      }
      if (node.type === "num") {
        if (!Number.isFinite(node.value)) throw new Error("Result is not finite.");
        return node.value;
      }
      if (node.type === "var") {
        if (!Object.prototype.hasOwnProperty.call(env, node.name)) {
          throw new Error("Unknown name: " + node.name);
        }
        const v = Number(env[node.name]);
        if (!Number.isFinite(v)) {
          throw new Error("Invalid value for " + node.name);
        }
        return v;
      }
      if (node.type === "neg") {
        return -evalNode(node.arg);
      }
      if (node.type === "call") {
        const fn = FUNCTIONS[node.name];
        if (!fn) throw new Error("Unknown function: " + node.name);
        const val = fn(evalNode(node.arg), angles);
        if (!Number.isFinite(val)) throw new Error("Result is not finite.");
        return val;
      }
      if (node.type === "bin") {
        const l = evalNode(node.left);
        const r = evalNode(node.right);
        let res;
        if (node.op === "+") res = l + r;
        else if (node.op === "-") res = l - r;
        else if (node.op === "*") res = l * r;
        else if (node.op === "/") res = l / r;
        else if (node.op === "^") res = Math.pow(l, r);
        else throw new Error("Unknown operator: " + node.op);
        if (!Number.isFinite(res)) throw new Error("Result is not finite.");
        return res;
      }
      throw new Error("Invalid formula node.");
    }

    const result = evalNode(tree);
    if (!Number.isFinite(result)) {
      throw new Error("Result is not finite.");
    }
    return result;
  }

  function roundSigFigs(value, sigfigs) {
    if (!Number.isFinite(value) || value === 0) return 0;
    const n = Math.max(1, Math.floor(Number(sigfigs) || 3));
    return Number(value.toPrecision(n));
  }

  function checkNumber(given, correct, tolerance) {
    const g = Number(given);
    const c = Number(correct);
    if (!Number.isFinite(g) || !Number.isFinite(c)) return false;

    const tol = tolerance && typeof tolerance === "object"
      ? tolerance
      : { type: "percent", value: 2 };
    const type = tol.type === "sigfigs" ? "sigfigs" : "percent";
    const value = Number.isFinite(Number(tol.value)) ? Number(tol.value) : (type === "sigfigs" ? 3 : 2);

    if (type === "sigfigs") {
      return roundSigFigs(g, value) === roundSigFigs(c, value);
    }

    if (c === 0) {
      return Math.abs(g) <= 1e-9;
    }
    return Math.abs(g - c) <= Math.abs(c) * (value / 100) + 1e-12;
  }

  return {
    MAX_EXPR_LENGTH,
    MAX_DEPTH,
    parse,
    evaluate,
    names,
    checkNumber,
    roundSigFigs,
  };
});

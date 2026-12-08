const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");

function loadPlugin() {
  const commands = [];
  const notices = [];
  const timers = new Map();
  let inputSource = "";
  let selectorError;
  let saveError;
  let switching;
  let nextTimer = 0;
  class Plugin {
    registerEditorExtension([createEditor]) { this.createEditor = createEditor; }
    addSettingTab(tab) { this.tab = tab; }
    addCommand(command) { this.command = command; }
    loadData() { return { imeSelectorPath: "selector", switchToEnglish: "en", switchToPrevious: "zh" }; }
    saveData(settings) {
      if (saveError) throw saveError;
      this.saved = { ...settings };
    }
  }
  class Setting {
    constructor(container) { container.settings.push(this); this.buttons = []; }
    setName(name) { this.name = name; return this; }
    setDesc(desc) { this.desc = desc; return this; }
    addToggle() { return this; }
    addText(build) {
      this.text = {
        setValue(value) { this.value = value; return this; },
        getValue() { return this.value; },
        onChange(callback) { this.change = callback; return this; },
      };
      build(this.text);
      return this;
    }
    addButton(build) {
      const button = {
        setDisabled(value) { this.disabled = value; return this; },
        setButtonText(label) { this.label = label; return this; },
        onClick(callback) { this.click = callback; return this; },
      };
      this.buttons.push(button);
      build(button);
      return this;
    }
  }
  const modules = {
    obsidian: {
      Plugin, Setting,
      PluginSettingTab: class { containerEl = { empty() { this.settings = []; } }; },
      Notice: class { constructor(message) { notices.push(message); } },
    },
    "@codemirror/view": { EditorView: { theme() {} }, ViewPlugin: { define: (create) => create } },
    "@codemirror/language": { syntaxTree: (state) => state.tree },
    child_process: {
      exec(command, _options, callback) {
        if (command === "selector") callback(selectorError, `${inputSource}\n`);
        else {
          commands.push(command);
          switching = () => {
            inputSource = command.split(" ").at(-1);
            callback(null, "");
          };
        }
      },
    },
  };
  const sandbox = {
    module: {}, require: (id) => modules[id], queueMicrotask, console,
    setTimeout(callback) { timers.set(++nextTimer, callback); return nextTimer; },
    clearTimeout(timer) { timers.delete(timer); },
  };
  vm.runInNewContext(`${source}\nmodule.exports.classify = isInsideMathBlock;`, sandbox);
  return {
    Plugin: sandbox.module.exports, commands, notices, timers,
    finishSwitch: () => switching(),
    setInputSource: (source) => { inputSource = source; },
    setSelectorError: (error) => { selectorError = error; },
    setSaveError: (error) => { saveError = error; },
    runTimer() {
      const [timer, callback] = timers.entries().next().value;
      timers.delete(timer);
      return callback();
    },
  };
}

function node(name, from, to, children = []) {
  children.forEach((child, i) => {
    child.nextSibling = children[i + 1];
  });
  return { name, from, to, children, firstChild: children[0] };
}

function state(text, pos, nodes = []) {
  const previousBreak = pos === 0 ? -1 : text.lastIndexOf("\n", pos - 1);
  const from = previousBreak + 1;
  const nextBreak = text.indexOf("\n", pos);
  const line = text.slice(from, nextBreak === -1 ? text.length : nextBreak);
  function visit(nodes, from, to, enter) {
    for (const entry of nodes) {
      if (entry.from <= to && entry.to >= from) {
        enter({ ...entry, node: entry });
        visit(entry.children, from, to, enter);
      }
    }
  }
  return {
    doc: { length: text.length, lineAt: () => ({ from, text: line, length: line.length, number: from ? 2 : 1 }) },
    selection: { main: { to: pos } },
    tree: {
      iterate: ({ from, to, enter }) => visit(nodes, from, to, enter),
      resolveInner(pos) {
        return nodes.find((node) => pos >= node.from && pos < node.to) || { name: "Document" };
      },
    },
  };
}

const classify = loadPlugin().Plugin.classify;

function checkPositions(example, nodes) {
  const text = example.replace("|", "");
  return classify({ state: state(text, example.indexOf("|"), nodes) });
}

test("leaves inline and display math at the closing delimiter, including at end of file", () => {
  const inline = [node("math-begin", 2, 3), node("math", 3, 4), node("math-end", 4, 5)];
  assert.equal(checkPositions("a |$x$", inline), false);
  assert.equal(checkPositions("a $|x$", inline), true);
  assert.equal(checkPositions("a $x|$", inline), true);
  assert.equal(checkPositions("a $x$|", inline), false);
  assert.equal(checkPositions("a $x$| text", inline), false);

  const end = node("HyperMD-math", 5, 12, [node("math-end", 5, 7)]);
  const block = [node("math-begin", 0, 2), node("HyperMD-math", 3, 4), end];
  assert.equal(checkPositions("$$\nx\n|$$ text", block), true);
  assert.equal(checkPositions("$$\nx\n$|$ text", block), true);
  assert.equal(checkPositions("$$\nx\n$$| text", block), false);
  assert.equal(checkPositions("$$\nx\n$$ te|xt", block), false);
});

test("keeps inline drafts in math while avoiding prose on the following line and literal dollars", () => {
  assert.equal(checkPositions("$\\xi(|)$", []), true);
  assert.equal(checkPositions("$\\xi_{|}$", []), true);
  assert.equal(checkPositions("$x_{(|a)}^2$", []), true);
  assert.equal(checkPositions("$ E=mc^|2 $", []), true);
  assert.equal(checkPositions("$ E=mc^2 $|", []), false);
  assert.equal(checkPositions("$x_{|", []), true);
  assert.equal(checkPositions("$x\n|prose", []), false);
  assert.equal(checkPositions("a \\$|5", []), false);
  assert.equal(checkPositions("`$|x$`", [node("inline-code", 1, 4)]), false);
  assert.equal(checkPositions("---\nprice: $|5\n---", [node("hmd-frontmatter", 10, 13)]), false);
  assert.equal(checkPositions("$$\n\n|", [node("HyperMD-math", 3, 3)]), true);
});

test("distinguishes prices from numeric formulas and inline drafts on the same line", () => {
  for (const text of [
    "预算 $20，明天再买|", "预算 $|20，明天再买", "Budget $20| and $30 tomorrow",
    "Budget $20 and $|30 tomorrow", "Costs $1,200.50 today|", "价 $ 20，明天|",
    "Pay $20-$30|", "Try $x+1$ or pay $20|", "Try $2+2$| now",
    "价格 $20，$x+1$|", "价格 $20$x+1$|", "价格 \\$20| 明天买",
  ]) assert.equal(checkPositions(text, []), false, text);

  for (const text of [
    "$2+|2$", "$2|0$", "$2+|", "$2x+|y$", "$2\\pi r|$", "$2(x+|1)$", "$2!|$", "$2,3|$", "$x_{|",
    "预算 $20，$x+|1$", "价格 $20$x+|1$", "Price $20, $2+|2$", "Try $ 2+|2 $", "$$20|$$",
  ]) assert.equal(checkPositions(text, []), true, text);
});

test("corrects the Obsidian inline math nodes that pair a price with a formula opener", () => {
  const nodes = [node("math-begin", 3, 4), node("math_number", 4, 6), node("error_math", 6, 7), node("math-end", 7, 8)];
  assert.equal(checkPositions("预算 $20|，$x+1$", nodes), false);
  assert.equal(checkPositions("预算 $20，$|x+1$", nodes), true);
  assert.equal(checkPositions("预算 $20，$x+|1$", nodes), true);
  assert.equal(checkPositions("预算 $20，$x+1$|", nodes), false);

  const numeric = [node("math-begin", 0, 1), node("math_number", 1, 2), node("math", 2, 4), node("math-end", 4, 5)];
  assert.equal(checkPositions("$2+|2$", numeric), true);
  assert.equal(checkPositions("$2+2$|", numeric), false);
});

test("diagnoses the configured selector and only saves a successfully read source", async () => {
  const { Plugin, commands, setInputSource, setSelectorError, setSaveError } = loadPlugin();
  const plugin = new Plugin();
  await plugin.onload();
  plugin.tab.display();
  const settings = plugin.tab.containerEl.settings;
  const prose = settings.find(({ name }) => name === "Input source outside math").text;
  const status = settings.find(({ name }) => name === "Current input source");
  const [check, capture] = status.buttons;
  setInputSource("com.example.pinyin");
  await check.click();
  assert.match(status.desc, /reported com\.example\.pinyin/);
  assert.equal(plugin.saved, undefined);
  assert.equal(prose.value, "zh");

  for (const [output, error, expected] of [
    ["", { code: 127 }, /installed and executable/],
    ["", { code: 126 }, /installed and executable/],
    ["", { killed: true }, /timed out/],
    ["", { code: 7 }, /exit 7/],
    ["", null, /printed no input source ID/],
    ["com.example.source\na second line", null, /returned .*second line/],
    ["com.example.source; example", null, /single input source ID/],
  ]) {
    setInputSource(output);
    setSelectorError(error);
    await capture.click();
    assert.match(status.desc, expected);
    assert.equal(plugin.settings.switchToPrevious, "zh");
    assert.equal(prose.value, "zh");
    assert.equal(plugin.saved, undefined);
    assert.equal(capture.disabled, false);
  }

  setInputSource("com.example.pinyin");
  setSaveError(new Error("read-only"));
  await capture.click();
  assert.match(status.desc, /could not save/);
  assert.equal(plugin.settings.switchToPrevious, "zh");
  setSaveError(null);
  plugin.switching = true;
  await capture.click();
  assert.match(status.desc, /automatic switch was in progress/);
  assert.equal(prose.value, "zh");
  plugin.switching = false;
  await capture.click();
  assert.match(status.desc, /Saved com\.example\.pinyin for prose/);
  assert.equal(prose.value, "com.example.pinyin");
  assert.equal(plugin.saved.switchToPrevious, "com.example.pinyin");
  assert.equal(plugin.saved.imeSelectorPath, "selector");
  assert.equal(plugin.saved.switchToEnglish, "en");
  assert.deepEqual(commands, []);
});

const tick = () => new Promise(setImmediate);

test("serializes switches and resynchronizes on Vim mode changes and command toggle", async () => {
  const { Plugin, commands, notices, finishSwitch } = loadPlugin();
  const plugin = new Plugin();
  await plugin.onload();
  let modeListener;
  const vim = {
    state: { vim: { insertMode: true } },
    on(_event, listener) { modeListener = listener; },
    off() { modeListener = null; },
  };
  const view = {
    state: state("text", 0),
    hasFocus: true,
    cm: vim,
    dom: { style: { removeProperty() {} }, classList: { remove() {} } },
  };
  const editor = plugin.createEditor(view);
  await tick();
  assert.deepEqual(commands, ["selector zh"]);

  vim.state.vim.insertMode = false;
  modeListener();
  await tick();
  assert.deepEqual(commands, ["selector zh"]);
  finishSwitch();
  await tick();
  assert.deepEqual(commands, ["selector zh", "selector en"]);
  finishSwitch();

  await plugin.command.callback();
  vim.state.vim.insertMode = true;
  modeListener();
  await tick();
  assert.equal(plugin.saved.enabled, false);
  assert.deepEqual(notices, ["IMSwitch paused"]);
  assert.equal(commands.length, 2);

  await plugin.command.callback();
  await tick();
  assert.equal(plugin.saved.enabled, true);
  assert.deepEqual(commands, ["selector zh", "selector en", "selector zh"]);
  finishSwitch();

  editor.destroy();
  assert.equal(modeListener, null);
  plugin.onunload();
});

test("colors the focused editor by the reported source and restores the theme on pause", async () => {
  const { Plugin, finishSwitch, setInputSource, runTimer, timers } = loadPlugin();
  const plugin = new Plugin();
  await plugin.onload();
  await plugin.updateSetting("englishCaretColor", "#3B82F6");
  await plugin.updateSetting("previousCaretColor", "#C2410C");
  const colors = new Map();
  const view = {
    state: state("text", 0),
    hasFocus: true,
    dom: {
      style: { setProperty: (key, value) => colors.set(key, value), removeProperty: (key) => colors.delete(key) },
      classList: { add() {}, remove() {} },
    },
  };
  const editor = plugin.createEditor(view);
  await tick();
  finishSwitch();
  await tick();
  await runTimer();
  assert.deepEqual([...colors.values()], ["#C2410C"]);

  setInputSource("en");
  await runTimer();
  assert.deepEqual([...colors.values()], ["#3B82F6"]);

  setInputSource("other");
  await runTimer();
  assert.equal(colors.size, 0);

  setInputSource("zh");
  await runTimer();
  await plugin.command.callback();
  await tick();
  assert.equal(colors.size, 0);
  assert.equal(timers.size, 0);
  editor.destroy();
  plugin.onunload();
});

const { Plugin, PluginSettingTab, Setting, Notice } = require("obsidian");
const { exec } = require("child_process");
const { EditorView, ViewPlugin } = require("@codemirror/view");
const { syntaxTree } = require("@codemirror/language");

const DEFAULT_SETTINGS = {
  switchToEnglish: "com.apple.keylayout.ABC",
  switchToPrevious: "com.tencent.inputmethod.wetype.pinyin",
  imeSelectorPath: "/opt/homebrew/bin/macism",
  enabled: true,
  englishCaretColor: "",
  previousCaretColor: "",
};

const caretTheme = EditorView.theme({
  "&.imswitch-caret": { "--caret-color": "var(--imswitch-caret-color)" },
  "&.imswitch-caret.cm-focused > .cm-scroller > .cm-cursorLayer > .cm-fat-cursor": {
    backgroundColor: "var(--imswitch-caret-color)",
  },
});

module.exports = class AutoSwitchInputPlugin extends Plugin {
  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
    this.editors = new Set();
    this.running = true;
    this.switching = false;
    this.switchRevision = 0;
    this.settingWrite = Promise.resolve();

    this.registerEditorExtension([ViewPlugin.define((view) => new IMEEditor(view, this)), caretTheme]);
    this.addSettingTab(new AutoSwitchInputSettingTab(this.app, this));
    this.addCommand({
      id: "toggle-auto-switching",
      name: "Toggle automatic input source switching",
      callback: async () => {
        const enabled = !this.settings.enabled;
        await this.updateSetting("enabled", enabled);
        new Notice(`IMSwitch ${enabled ? "enabled" : "paused"}`);
      },
    });
  }

  onunload() {
    this.running = false;
    this.pendingSwitch = null;
    for (const editor of this.editors) editor.stopCaretPolling();
  }

  updateSetting(key, value) {
    const write = this.settingWrite.then(async () => {
      await this.saveData({ ...this.settings, [key]: value });
      this.settings[key] = value;
      for (const editor of this.editors) editor.queueSync();
    });
    this.settingWrite = write.catch(() => {});
    return write;
  }

  async requestSwitch(editor, command) {
    this.pendingSwitch = { editor, command };
    this.switchRevision++;
    if (this.switching) return;

    this.switching = true;
    // Input sources are shared by the OS. Run one switch at a time and keep the latest request.
    while (this.pendingSwitch) {
      const request = this.pendingSwitch;
      this.pendingSwitch = null;
      if (!request.editor.canControl() || request.editor.target?.command !== request.command) continue;
      try {
        await runSelector(request.command);
      } catch (error) {
        console.error("IMSwitch could not change the input source:", error);
      }
    }
    this.switching = false;
  }
};

function runSelector(command) {
  return new Promise((resolve, reject) => {
    exec(command, { timeout: 3000 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout.trim());
    });
  });
}

class IMEEditor {
  constructor(view, plugin) {
    this.view = view;
    this.plugin = plugin;
    this.onVimModeChange = () => this.queueSync();
    plugin.editors.add(this);
    this.queueSync();
  }

  update(update) {
    if (update.docChanged || update.selectionSet || update.focusChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) || this.vim !== this.view.cm) {
      this.queueSync();
    }
  }

  queueSync() {
    if (this.syncQueued) return;
    this.syncQueued = true;
    queueMicrotask(() => {
      this.syncQueued = false;
      if (!this.destroyed && this.plugin.running) this.sync();
    });
  }

  canControl() {
    return !this.destroyed && this.plugin.running && this.plugin.settings.enabled && this.view.hasFocus;
  }

  watchVim(vim) {
    if (this.vim === vim) return;
    this.vim?.off?.("vim-mode-change", this.onVimModeChange);
    this.vim = vim;
    vim?.on?.("vim-mode-change", this.onVimModeChange);
  }

  sync() {
    // Obsidian attaches its Vim adapter to the CodeMirror view when Vim mode is enabled.
    this.watchVim(this.view.cm);
    if (!this.canControl()) {
      this.target = null;
      this.stopCaretPolling();
      return;
    }

    const settings = this.plugin.settings;
    const vimState = this.vim?.state?.vim;
    const vimCommandMode = vimState?.insertMode === false;
    const useEnglish = vimCommandMode || isInsideMathBlock(this.view);
    const args = useEnglish ? settings.switchToEnglish : settings.switchToPrevious;
    const command = `${settings.imeSelectorPath} ${args}`;
    if (!this.target || this.target.command !== command || this.target.vimCommandMode !== vimCommandMode) {
      this.target = { command, vimCommandMode };
      if (settings.imeSelectorPath.trim() && args.trim()) this.plugin.requestSwitch(this, command);
    }

    if (isHexColor(settings.englishCaretColor) || isHexColor(settings.previousCaretColor)) {
      this.scheduleCaretPoll(0);
    } else {
      this.stopCaretPolling();
    }
  }

  scheduleCaretPoll(delay) {
    if (this.caretTimer || this.readingCaret) return;
    this.caretTimer = setTimeout(() => this.pollCaret(), delay);
  }

  async pollCaret() {
    this.caretTimer = null;
    const settings = this.plugin.settings;
    if (!this.canControl() || !(isHexColor(settings.englishCaretColor) || isHexColor(settings.previousCaretColor))) return;

    const path = settings.imeSelectorPath;
    if (!this.plugin.switching && path.trim()) {
      this.readingCaret = true;
      const revision = this.plugin.switchRevision;
      let source;
      try {
        source = await runSelector(path);
      } catch {
        // A switch-only selector can still be used with the theme's caret color.
      }
      this.readingCaret = false;
      if (this.canControl() && path === settings.imeSelectorPath && revision === this.plugin.switchRevision) {
        if (source === settings.switchToEnglish.trim()) this.setCaretColor(settings.englishCaretColor);
        else if (source === settings.switchToPrevious.trim()) this.setCaretColor(settings.previousCaretColor);
        else this.setCaretColor("");
      }
    } else if (!path.trim()) {
      this.setCaretColor("");
    }

    if (this.canControl()) this.scheduleCaretPoll(1000);
  }

  setCaretColor(color) {
    const { dom } = this.view;
    if (isHexColor(color)) {
      dom.style.setProperty("--imswitch-caret-color", color);
      dom.classList.add("imswitch-caret");
    } else {
      dom.style.removeProperty("--imswitch-caret-color");
      dom.classList.remove("imswitch-caret");
    }
  }

  stopCaretPolling() {
    clearTimeout(this.caretTimer);
    this.caretTimer = null;
    this.setCaretColor("");
  }

  destroy() {
    this.destroyed = true;
    this.watchVim(null);
    this.stopCaretPolling();
    this.plugin.editors.delete(this);
  }
}

function isHexColor(color) {
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color);
}

function syntaxMathAt(tree, pos) {
  let inside;
  let block = false;
  tree.iterate({
    from: pos,
    to: pos,
    enter({ name, node, from, to }) {
      if (name.includes("math-begin")) inside = pos > from;
      else if (name.includes("math-end")) inside = pos < to;
      else if (name.includes("HyperMD-math")) {
        block = true;
        inside = true;
        // Obsidian can mark the entire closing line as math, including prose after `$$`.
        for (let child = node.firstChild; child; child = child.nextSibling) {
          if (child.name.includes("math-begin")) inside = pos > child.from;
          if (child.name.includes("math-end")) {
            inside = pos < child.to;
            break;
          }
        }
      } else if (name.includes("math") && inside === undefined) inside = true;
    },
  });
  return { inside, block };
}

function isInsideMathBlock(view) {
  const { state } = view;
  const pos = state.selection.main.to;
  const line = state.doc.lineAt(pos);
  const tree = syntaxTree(state);
  const { inside, block } = syntaxMathAt(tree, pos);
  const mayContainPrice = /\$[ \t]*\d/.test(line.text);
  if (block || (inside !== undefined && !mayContainPrice)) return inside;

  // The parser can omit the final empty line of an unfinished block.
  if (pos === state.doc.length && line.length === 0 && line.number > 1) {
    return syntaxMathAt(tree, line.from - 1).inside === true;
  }

  // A price can have no math nodes, or Obsidian can pair it with the next formula's opening dollar.
  // Recheck single-dollar pairs on that line. Keep the parser's result when no price is involved.
  const dollars = [...line.text.matchAll(/\\.|\$+/g)].filter(({ 0: token, index }) =>
    token[0] === "$" && token.length <= 2 && !inLiteralText(tree.resolveInner(line.from + index, 1)));
  let foundPrice = false;
  let open = 0;
  for (const [index, dollar] of dollars.entries()) {
    const start = line.from + dollar.index;
    if (start >= pos) break;
    const length = dollar[0].length;
    if (!mayContainPrice && tree.resolveInner(start, 1).name.includes("math")) {
      open = 0;
      continue;
    }
    if (!open) {
      if (length === 1 && mayContainPrice && isDollarAmount(line.text, dollars, index)) foundPrice = true;
      else open = length;
    } else if (open === length && pos >= start + length) {
      open = 0;
    }
  }
  return foundPrice ? open > 0 : inside ?? (open > 0);
}

function isDollarAmount(text, dollars, index) {
  const next = dollars[index + 1];
  const between = text.slice(dollars[index].index + 1, next?.index);
  const amount = between.match(/^[ \t]*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/);
  if (!amount) return false;

  const gap = between.slice(amount[0].length);
  const tail = gap.trim();
  const after = dollars[index + 2];
  const following = next ? text.slice(next.index + 1, after?.index) : "";
  // A separator followed by another dollar amount can be a range or a list of prices.
  if (next?.[0] === "$" && /^[+\-*/]$/.test(tail) && /^\d/.test(following)) return true;
  if (/^[+\-*/=^_\\{<>\[|]/.test(tail) || /^[a-z][+\-*/=^_\\{<>\[|]/i.test(gap)) return false;
  if (/^\(\s*[\da-z]\s*[+\-*/=^_)]/i.test(tail)) return false;
  if (/^[a-z]$/i.test(gap)) return false;
  if (next?.[0] !== "$") return true;
  if (/^(?:[a-z]+|,\d+|!)$/i.test(gap)) return false;

  // The next dollar can begin a price or formula. An adjacent pair such as $20$
  // needs a third dollar to distinguish it from a complete numeric formula.
  return /^[\da-z\\{(]/i.test(following) && (gap.length > 0 || (after?.[0] === "$" && /\S$/.test(following)));
}

function inLiteralText(node) {
  for (; node; node = node.parent) {
    if (node.name.includes("inline-code") || node.name.includes("codeblock") || node.name.includes("frontmatter")) {
      return true;
    }
  }
  return false;
}

class AutoSwitchInputSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Automatic input source switching")
      .addToggle((toggle) => toggle.setValue(this.plugin.settings.enabled)
        .onChange((value) => this.plugin.updateSetting("enabled", value)));

    this.addText("English input source", "Input source ID or command arguments for math and Vim Normal mode.", "switchToEnglish");
    const prose = this.addText("Input source outside math", "Input source ID or command arguments for editing prose.", "switchToPrevious");
    const selector = this.addText("IME selector command", "Path to the input source switching command.", "imeSelectorPath");
    this.addSelectorControls(prose, selector);
    this.addText("English input caret color", "Use a hex color such as #3B82F6, or leave blank to use the theme.", "englishCaretColor");
    this.addText("Prose input caret color", "Use a hex color such as #C2410C, or leave blank to use the theme.", "previousCaretColor");
  }

  addText(name, description, key) {
    let field;
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(description)
      .addText((text) => {
        field = text;
        text.setValue(this.plugin.settings[key]).onChange((value) => this.plugin.updateSetting(key, value.trim()));
      });
    return field;
  }

  addSelectorControls(prose, selector) {
    const status = new Setting(this.containerEl)
      .setName("Current input source")
      .setDesc("With settings open, select your usual prose input source from the system input menu.");
    const buttons = [];
    const read = async (save) => {
      for (const button of buttons) button.setDisabled(true);
      status.setDesc("Reading the current input source…");
      const path = selector.getValue().trim();
      const previous = prose.getValue();
      try {
        const source = await this.readInputSource(path);
        if (save) {
          if (path !== selector.getValue().trim() || previous !== prose.getValue()) {
            throw new Error("The configuration changed during the check. Try again to use the current settings.");
          }
          try {
            await this.plugin.updateSetting("switchToPrevious", source);
          } catch {
            throw new Error(`Read ${source}, but could not save the setting. Check that Obsidian can write to the vault's configuration folder.`);
          }
          if (prose.getValue() === previous) prose.setValue(source);
        }
        status.setDesc(save ? `Saved ${source} for prose.` : `The selector ran successfully and reported ${source}.`);
      } catch (error) {
        status.setDesc(error.message);
      } finally {
        for (const button of buttons) button.setDisabled(false);
      }
    };
    status.addButton((button) => buttons.push(button.setButtonText("Check selector").onClick(() => read(false))));
    status.addButton((button) => buttons.push(button.setButtonText("Use current input source").onClick(() => read(true))));
  }

  async readInputSource(command) {
    if (!command) throw new Error("Enter an IME selector command. On macOS, run command -v macism in Terminal to find its path.");
    const retry = "An automatic switch was in progress. Select your prose input source while settings are open, then try again.";
    if (this.plugin.switching) throw new Error(retry);
    const revision = this.plugin.switchRevision;
    let output;
    try {
      output = await runSelector(command);
    } catch (error) {
      if (error.killed) throw new Error("The selector timed out. Run the configured command without a source ID in Terminal to check it.");
      if (error.code === 126 || error.code === 127) {
        throw new Error("The selector could not be run. Check that it is installed and executable, and enter its full path. Quote paths containing spaces.");
      }
      throw new Error(`The selector failed${error.code ? ` (exit ${error.code})` : ""}. Run the configured command without a source ID in Terminal to see the error.`);
    }
    if (this.plugin.switching || revision !== this.plugin.switchRevision) throw new Error(retry);
    if (!output) throw new Error("The selector ran but printed no input source ID. Try macism or enter your source ID or arguments manually.");
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.:+@-]*$/.test(output)) {
      throw new Error(`The selector returned ${JSON.stringify(output.slice(0, 160))}. Capture requires a single input source ID. Enter custom arguments manually.`);
    }
    return output;
  }
}

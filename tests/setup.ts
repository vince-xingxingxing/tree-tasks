// @ts-nocheck
const proto = HTMLElement.prototype;

proto.addClass = function (...classes) {
  for (const value of classes) {
    if (!value) continue;
    for (const cls of String(value).split(/\s+/u)) {
      if (cls) this.classList.add(cls);
    }
  }
  return this;
};

proto.removeClass = function (...classes) {
  for (const value of classes) {
    if (!value) continue;
    for (const cls of String(value).split(/\s+/u)) {
      this.classList.remove(cls);
    }
  }
  return this;
};

proto.toggleClass = function (cls, value) {
  if (value === undefined) this.classList.toggle(cls);
  else this.classList.toggle(cls, Boolean(value));
  return this;
};

proto.hasClass = function (cls) {
  return this.classList.contains(cls);
};

proto.empty = function () {
  while (this.firstChild) this.removeChild(this.firstChild);
  return this;
};

proto.setText = function (value) {
  this.textContent = String(value);
  return this;
};

proto.appendText = function (value) {
  this.appendChild(document.createTextNode(String(value)));
  return this;
};

proto.createEl = function (tag, options, callback) {
  const node = document.createElement(tag);
  if (typeof options === "string") {
    node.className = options;
  } else if (options) {
    if (options.cls) node.className = options.cls;
    if (options.text !== undefined) node.textContent = String(options.text);
    if (options.attr) {
      for (const [key, value] of Object.entries(options.attr)) {
        node.setAttribute(key, String(value));
      }
    }
  }
  this.appendChild(node);
  callback?.(node);
  return node;
};

proto.createDiv = function (options, callback) {
  return this.createEl("div", options, callback);
};

proto.createSpan = function (options, callback) {
  return this.createEl("span", options, callback);
};

const raf = (callback) => setTimeout(() => callback(Date.now()), 0);
globalThis.requestAnimationFrame = raf;
window.requestAnimationFrame = raf;
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
window.cancelAnimationFrame = (id) => clearTimeout(id);

// Obsidian globals used by src/ui/dom.ts
globalThis.activeDocument = document;
globalThis.createEl = (tag, options) => {
  const node = document.createElement(tag);
  if (typeof options === "string") node.className = options;
  else if (options) {
    if (options.cls) node.className = options.cls;
    if (options.text !== undefined) node.textContent = String(options.text);
  }
  return node;
};

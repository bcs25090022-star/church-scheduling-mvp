// One click listener for the coordinator screens.
// Each screen adds its own buttons with onClick(selector, handler), in start-up order.
// A click goes to the first handler whose selector matches; the rest are skipped.

var handlers = [];

// handler(el, target): el is the matched element, target the element that was clicked
export function onClick(selector, handler) {
  handlers.push(function (target) {
    var el = target.closest(selector);
    if (!el) return false;
    handler(el, target);
    return true;
  });
}

// For checks that are not a plain selector: test(target) returns true once it has handled the click
export function onClickWhen(test) {
  handlers.push(test);
}

export function handleClick(e) {
  for (var i = 0; i < handlers.length; i++) {
    if (handlers[i](e.target)) return;
  }
}

export const textOrder = (a, b) =>
  String(a || "").localeCompare(String(b || ""), "en", {
    numeric: true,
    sensitivity: "base",
  });
// Match the flight order used in the Sheets Data Legend.
const flightOrder = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "abroad"];

function flightPosition(label) {
  const position = flightOrder.indexOf(String(label ?? "").trim().toLowerCase().replace(/ flight$/, ""));
  return position === -1 ? flightOrder.length : position;
}

export const compareFlightLabels = (a, b) =>
  flightPosition(a) - flightPosition(b) || textOrder(a, b);

export const alphabetic = (a, b) =>
  textOrder(a.lastName, b.lastName) ||
  textOrder(a.firstName, b.firstName) ||
  textOrder(a.personId, b.personId);

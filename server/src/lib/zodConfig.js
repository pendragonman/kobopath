import * as z from "zod";

// Plain-English fallbacks for validation errors that reach the app. A message
// written on a schema (e.g. .min(1, "Give the account a name")) still wins.
z.config({
  customError: (issue) => {
    switch (issue.code) {
      case "invalid_type":
        return issue.input === undefined || issue.input === null
          ? "Please fill in all the required fields."
          : "One of the values isn’t in the right form. Check it and try again.";
      case "too_small":
        return issue.origin === "string"
          ? issue.minimum <= 1
            ? "Please fill in all the required fields."
            : `That’s too short. Use at least ${issue.minimum} characters.`
          : issue.origin === "number"
            ? "That amount is too small."
            : "Please add at least one item.";
      case "too_big":
        return issue.origin === "string"
          ? `That’s too long. Keep it under ${issue.maximum} characters.`
          : issue.origin === "number"
            ? "That amount is too large."
            : "That’s too many at once.";
      case "invalid_format":
        return issue.format === "email" ? "Enter a valid email address." : "Check the format and try again.";
      case "invalid_value":
        return "Choose one of the options offered.";
      default:
        return undefined;
    }
  },
});

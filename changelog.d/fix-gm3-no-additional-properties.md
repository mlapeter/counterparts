- **No tool schema says `additionalProperties` any more.** Gemini reads a tool's arguments in an
  OpenAPI subset that has no such keyword, and six of our tools (wake, recall, status, scope, meet,
  delete_memory) carried it, so every Gemini request with our tools in it was refused before a
  tool was called. An argument a tool does not name is still ignored, as it always was, and a
  test now refuses the keyword anywhere in a served list.

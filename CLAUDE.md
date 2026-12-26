# Closeout

- **Run the tests on Linux too.** Two tests once passed only because Windows' temporary paths are long.
- **When you break code on purpose to test the tests, include one harmless change that must pass.** Without it, a run in
  which every copy failed for another reason looked like full coverage.

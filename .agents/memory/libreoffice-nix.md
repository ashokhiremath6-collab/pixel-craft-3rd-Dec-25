---
name: LibreOffice conversion on Nix
description: Non-obvious binary discovery and output-format behavior of libreoffice-convert.
---

A declared LibreOffice system dependency does not guarantee that the npm converter can find it. Its Linux defaults search conventional `/usr/bin` locations, not the Nix runtime PATH. Also pass bare output formats such as `txt` and `doc`, not extension-style `.txt` or `.doc`.

**Why:** Actual Word conversion failed despite a working `soffice` command; the library's executable lookup and expected destination filenames differed from these assumptions.

**How to apply:** Resolve candidate executables from the runtime search path, use isolated temporary profiles with a timeout, and verify a real conversion rather than only checking that the system package exists.

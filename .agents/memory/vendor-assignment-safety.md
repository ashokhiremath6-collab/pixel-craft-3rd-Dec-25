---
name: Vendor project assignment safety
description: Why vendor assignment changes must preserve quotation links and financial history.
---

Assigning a vendor to additional projects is additive. Reuse an existing project-vendor link if present; do not replace all links or delete unchecked links from the vendor form.

**Why:** Project-vendor links also represent multiple quotations and can be referenced by BOQs and files. Treating them as simple checkbox membership rows risks destroying quote history. Financial entries belong to their recorded projects, not to every newly assigned project.

**How to apply:** Keep existing assignments protected in the vendor form. Save new links with vendor changes atomically, validate workspace/project access, and serialize concurrent saves per vendor to avoid duplicate blank links. A separate explicit removal workflow would need dependency and financial checks. Legacy payments without project IDs remain subject to the existing sole-project inference rule; never silently copy or allocate them across newly assigned projects.

- **Closing an open item in words no longer keeps it reading as still open.** A memory that revises an open item with
  `unresolved: false` and no `status` used to take the old memory's asked, planned or proposed status and its title
  (such as "… waits on …"), even when its words said "Done:". Now neither is carried, the reply says the status was
  not carried, and a title is asked for, as an explicit `status: "done"` already did. A quiet dated plan closed that
  way no longer keeps its old title either. A revision that doesn't close anything still carries both.

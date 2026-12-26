- **A hosted deploy starts faster, and no longer slower with every account.** Before it answers, the server checks
  each store in the backup bucket: was it deleted, and is its key there. Those reads ran one at a time, about two
  round trips per account. They now run 16 at a time. Every write and every decision still happens one store at a
  time, in the same order, and a failed check stops the start exactly as before. Hosted only.

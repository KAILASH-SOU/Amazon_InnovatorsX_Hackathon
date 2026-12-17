# Algorithms — Secret Santa, Sorted

This document explains the graph theory behind `lib/draw-engine/` in plain language with worked examples.

## 1. Bipartite Perfect Matching (Feasibility)

We model a group of $n$ participants as a directed bipartite graph $(G, R, E)$:

- **Left side ($G$)**: Every active member as a _giver_.
- **Right side ($R$)**: Every active member as a _receiver_.
- **Allowed edges ($E$)**: Edge $(g \to r)$ exists if and only if $g \neq r$ (no self-gifting) and every plugged-in `Constraint.allows(g, r)` returns `true`.

A valid Secret Santa draw is a **perfect matching** of size $n$ (every giver has 1 unique receiver, and every receiver has 1 unique giver).

We compute a maximum-cardinality matching using **Hopcroft–Karp** ($O(E \sqrt{V})$). At our group cap ($n \le 50$), Hopcroft–Karp executes in well under a millisecond.

---

## 2. Why Can't We Draw? (Hall-Condition Violator Search)

By **Hall's Marriage Theorem**, a bipartite graph has a perfect matching if and only if for every subset of givers $S \subseteq G$, the set of eligible receivers $N(S) \subseteq R$ satisfies $|N(S)| \ge |S|$.

When Hopcroft–Karp returns a maximum matching $M$ of size $< n$:

1. Pick any unmatched giver $u_0$.
2. Run an **alternating-path BFS** from $u_0$:
   - From any visited giver $g \in S$, follow all **allowed** edges $(g \to r)$ to add $r$ to $T$.
   - Because $M$ is already a _maximum_ matching, **no receiver in $T$ can be unmatched** (otherwise $u_0 \leadsto r$ would be an augmenting path, contradicting maximality).
   - Therefore, every $r \in T$ is matched to a unique giver $g' = M^{-1}(r)$. Follow that matched edge backward to add $g'$ to $S$ and continue BFS.

When BFS finishes:

- Every neighbor of $S$ lies in $T$, so $N(S) = T$.
- $T$ is in 1-to-1 correspondence with $S \setminus \{u_0\}$.
- Therefore, if $|S| = k$, then $|N(S)| = k - 1$ **always**.

### Worked Example

Suppose we have 5 participants: **Alice, Bob, Carol, Dave, Eve**.
Exclusions block all pairs inside `{Alice, Bob, Carol}`:

- `Alice` can only give to `{Dave, Eve}`
- `Bob` can only give to `{Dave, Eve}`
- `Carol` can only give to `{Dave, Eve}`

Suppose Hopcroft–Karp matches `Alice -> Dave` and `Bob -> Eve`, leaving `Carol` unmatched:

1. Start BFS at `Carol`: $S = \{\text{Carol}\}$.
2. `Carol` can reach `{Dave, Eve}`: $T = \{\text{Dave, Eve}\}$.
3. `Dave` is matched to `Alice`, and `Eve` is matched to `Bob`: $S = \{\text{Carol, Alice, Bob}\}$.
4. `Alice` and `Bob` only have edges into `{Dave, Eve}`, which are already in $T$. BFS stops.

Result: `offendingGivers = [Carol, Alice, Bob]` ($k = 3$), `allowedReceivers = [Dave, Eve]` ($k - 1 = 2$).
Explanation: **"Draw impossible: these 3 people (Carol, Alice, Bob) can only give to these 2 people (Dave, Eve)."**

---

## 3. Near-Uniform Randomization

Hopcroft–Karp returns _one_ deterministic maximum matching (even with shuffled adjacency lists, structural bias can remain). To randomize:

1. Start from the valid matching $\pi$.
2. Run $R = \max(200, 4n^2)$ Markov-chain steps using `RandomSource` (`crypto.getRandomValues` in production, `SeededRandomSource` in tests).
3. Each step proposes either:
   - A **2-swap**: pick $a, b$; swap $\pi(a), \pi(b)$ if both new edges are allowed.
   - A **3-cycle rotation**: pick $a, b, c$; rotate $(\pi(a), \pi(b), \pi(c)) \to (\pi(b), \pi(c), \pi(a))$ if all 3 new edges are allowed.

> **Important mathematical note**: This Markov chain produces **near-uniform** (not provably uniform) samples across constrained bipartite graphs, because 2-swaps and 3-cycles are practical local moves rather than a full permanent-based sampler (exact uniform sampling is #P-hard in general).

When `avoidMutualPairs` is enabled, the engine runs a greedy 2-cycle elimination pass and rejects moves that reintroduce $A \leftrightarrow B$ pairs. If 2-cycles are mathematically forced (for instance, $n = 2$), it falls back cleanly to a valid matching and sets `mutualPairsAvoided = false`.

---

## 4. Shortest-Path Dropout Repair

Suppose after drawing $\pi$, member $X$ drops out. Let:

- $P$ be the person who drew $X$ ($\pi(P) = X$)
- $S$ be the person $X$ drew ($\pi(X) = S$)

Removing $X$ and the two edges $(P \to X)$ and $(X \to S)$ leaves a matching $M'$ on $V' = V \setminus \{X\}$ of size $|V'| - 1$, where **$P$ is the sole unmatched giver** and **$S$ is the sole unmatched receiver**.

By Berge's augmenting path theorem, a valid repair exists on $V'$ if and only if there is an augmenting path from $P$ to $S$ in $M'$. Running **unweighted BFS** from $P$ to $S$ finds the path with the **minimum number of changed assignments**:

- **Case A ($P \to S$ allowed)**: Length-1 augmenting path. Only **1** assignment changes ($P \to S$).
- **Case B ($P \to S$ excluded, e.g. $P$ and $S$ are partners)**: BFS finds a path like $P \xrightarrow{\text{new}} r_1 \xleftarrow{\text{old}} g_1 \xrightarrow{\text{new}} S$. Only **2** assignments change ($P \to r_1$ and $g_1 \to S$).
- **Case C ($P = S$, mutual pair dropout)**: When $P \leftrightarrow X$, removing $X$ leaves $P$ unmatched on both sides. Because self-loops ($P \to P$) are excluded from `adj`, BFS naturally skips $(P, P)$ and finds the shortest 2-edge (or longer) augmenting path $P \to r_1 \leftarrow g_1 \to P$, changing as few as **2** assignments.

### Repair Privacy Levels

1. **`MINIMAL`**: Applies only the BFS shortest augmenting path. Fewest disruptions, though anyone whose assignment changed knows they were on the $P \leadsto S$ chain.
2. **`BALANCED`**: Applies the minimal repair, then runs up to 2 random valid **decoy 2-swaps** strictly among _uninvolved_ members. Now a changed assignment no longer implies involvement with the dropout.
3. **`FULL_REDRAW`**: Discards $\pi$ and draws a fresh matching on $V \setminus \{X\}$. Zero correlation with the prior draw, at the cost of updating most participants.

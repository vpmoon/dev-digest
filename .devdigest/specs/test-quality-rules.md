# Test Quality Rules — DevDigest

## 1. No database mocks in integration tests

Integration tests (`*.it.test.ts`) must use a real Postgres instance via testcontainers.
Never mock the DB layer in integration tests — this masks migration failures and schema drift.

**Violation example:**
```ts
vi.mock('../../db', () => ({ db: { select: vi.fn() } }));
```

## 2. Do not mock the system under test

A test that mocks the module it is testing only verifies the mock itself.
Only mock external dependencies (LLM, GitHub API, file system) — never the code being tested.

**Violation example:**
```ts
vi.mock('../my-service'); // then testing my-service — tautological
```

## 3. Use userEvent over fireEvent in RTL tests

`userEvent` simulates real browser interactions (focus, keyboard, pointer events).
`fireEvent` bypasses browser behavior and misses interaction side-effects.

**Correct:**
```ts
await userEvent.click(button);
await userEvent.type(input, 'hello');
```

## 4. One behavior per test

Each `it()`/`test()` block must assert exactly one behavior.
Multiple unrelated assertions in one test make failure diagnosis harder.

**Violation example:**
```ts
it('works', () => {
  expect(result.status).toBe(200);
  expect(result.body.name).toBe('Alice');
  expect(emailSent).toBe(true); // unrelated behavior
});
```

## 5. No `any` in test fixtures

Test fixtures and mock data must be fully typed.
Using `any` hides type contract violations that the test is supposed to catch.

**Violation example:**
```ts
const mockDoc = { id: '1' } as any;
```

## 6. Test names describe scenarios, not function names

Test names must read as sentences describing user-observable behavior or system contracts.

**Wrong:** `it('handleToggle works')`
**Correct:** `it('detaches a document when the checkbox is unchecked')`

## 7. No real timers or wall-clock dates

Tests must not rely on `Date.now()`, `new Date()`, or `setTimeout` without mocking.
Use `vi.useFakeTimers()` and `vi.setSystemTime()` for time-dependent logic.

**Violation example:**
```ts
expect(result.createdAt).toBe(new Date().toISOString()); // flaky
```

## 8. Optimistic update tests must assert rollback on error

Any component test that covers an optimistic UI update must also test the error path:
the UI must revert to its previous state when the mutation fails.

## 9. Integration tests must clean up after themselves

Each `*.it.test.ts` must use `beforeEach`/`afterEach` to truncate or roll back test data.
Leaking rows between tests causes non-deterministic failures in CI.

## 10. No skipped tests without a linked issue

`it.skip()` or `xit()` is only allowed with a comment linking to an open issue.

**Violation example:**
```ts
it.skip('reorder persists after refresh'); // no reason given
```

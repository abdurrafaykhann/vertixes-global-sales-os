# 2. Deterministic safeguards around the model

**Status:** accepted

## Context
A language model classifies replies and drafts answers. It can misread "I don't want any more emails", or call a legal threat a question. Those errors are expensive and legal in nature.

## Decision
The model proposes; plain rules decide what is allowed to happen. Unsubscribe detection, legal-keyword matching (whole words, so "issue" never trips "sue"), pricing mentions, quoted-text stripping and the "needs a human" decision are deterministic code in `reply-rules.ts`, applied before and after the model. The model's result can add caution but never remove it. A labelled golden set and `npm run eval:classifier` measure the classifier, and every real miss becomes a new golden case.

## Consequences
- The most dangerous failures don't depend on a model behaving.
- Rules are testable line by line; model quality is a measured number, not a hope.
- Rules are blunt: some harmless messages are escalated to a human. Accepted; a person reading one extra message costs less than a missed unsubscribe.
- Rule lists need maintenance as new phrasings appear. The golden set is the mechanism for that.

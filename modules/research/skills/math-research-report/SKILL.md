---
name: math-research-report
description: Prepare concise mathematical research reports for an advisor, collaborators, or a seminar from existing drafts, notes, or formalizations. Use for selecting results to present, writing precise theorem statements, producing standalone LaTeX handouts and checked PDFs, or making matching short proof sketches in English or Chinese. For new proof discovery or a full literature survey, use the corresponding research workflow.
---

# Math research reports

Work at the stage the user requested. A typical sequence is a short selection list, precise statements, an English handout, and an optional Chinese proof sketch. Skip stages already settled in the conversation. Do not require a selection round if the user has specified the scope or delegated selection.

## Identify and select results

- Infer audience, purpose, source scope, language and length from the request. Read project instructions and locate the actual mathematical sources. Use indexes to navigate, then read statements, standing conventions, definitions, relevant proof steps, corrections and review notes. Prefer the strongest version supported by the evidence.
- Keep a working correspondence between candidate numbers, source sections or formal declarations, hypotheses, conclusions, status and final report numbers. Track exclusions across turns. Distinguish duplicate formulations, genuine generalizations and independent results.
- If asked to let the user choose, give a short numbered menu grouped by topic. Give each candidate its distinguishing hypotheses and payoff in one or two lines. Stop there. If a remembered result differs from the evidence, identify the closest supported statement and ask a targeted question when necessary. Never silently exchange two invariants or turn a special case into a classification.
- For a progress report, distinguish what changed since the specified baseline from earlier work. Separate proved steps, conditional results, candidate arguments and open problems. Include dates only when supported.

## Write statements an advisor can read independently

Default to concise paper-style English for formal results. Use the requested language and format when specified. Lead with the mathematics. Omit proofs in a statements-only handout.

1. Define notation and specialized terms near first use. Give operational definitions for project-specific notions. Replace shorthand such as “the auxiliary condition” with the actual quantified hypothesis or formula.
2. Make each result independently readable. Specify ambient objects, base field or characteristic, regularity, quantifiers, maps, parameters, positivity and other substantive assumptions where relevant. Repeat essential hypotheses in corollaries. Avoid “as above”, “the common setup” and “the same conclusion”. Separate results with different assumptions and restate their conclusions.
3. Distinguish existence from conclusions assuming existence, a general object from every object, and a necessary condition from an equivalence. Check endpoint cases, zero parameters and exceptional dimensions. State what a bound leaves open. Give explicit constructions when they materially clarify the result.
4. Group related statements by topic. Renumber the final selection consecutively across theorems, propositions and corollaries unless source numbering was requested. Preserve logical dependencies. Update cross-references and any companion documents after renumbering.
5. Check every statement against its source. Report unresolved conflicts or gaps honestly. Distinguish a proposed proof, human review, computational tests and a formal verification of a precise instance. State the verified parameters when formal coverage is narrower.
6. For comparisons with prior work, inspect the relevant version of the original paper. Match hypotheses, specializations and conclusions explicitly. State any additional inputs needed for the implication and cite the theorem numbers and version. If the source is unavailable, qualify the comparison. Avoid unsupported priority claims.

## Produce the requested artifacts

- For a portable handout, use a single self-contained TeX file with standard packages, local macros, and short inline references when needed. Avoid external inputs, private paths and dependencies on project files. Respect requested bibliography conventions. Keep full manuscripts unchanged. Use the project's reporting directory or a separate reports directory.
- For a short Chinese companion, use a separate file such as selected-results-sketch-zh.tex. Follow the final English numbering and notation exactly. Give the key idea, the decisive estimate or construction, and the limitation for each result. Combine related items when useful while identifying each number. Aim for one or two pages when feasible. Avoid translating the full manuscript. Preserve the English original. Use XeLaTeX with ctex and available CJK fonts.
- Compile requested PDFs from the report directory, for example with `latexmk -xelatex -halt-on-error -interaction=nonstopmode FILE.tex`. Use a compatible engine if the project specifies one. Verify standalone portability in a clean temporary directory when relevant.
- Inspect final logs for errors, missing glyphs, substitutions, overfull boxes and unresolved references. Check extracted text against the selection and numbering. Render every page with a PDF renderer such as `pdftoppm` and inspect equations, margins, page breaks, headings, white space and CJK text. Repair and repeat after changes. Clean only generated intermediates belonging to this report.
- Deliver links to the requested sources and PDFs with a brief account of completed checks and any remaining mathematical or build limitations. If only a list or chat explanation was requested, return that directly. Keep drafts local unless the user requests distribution.

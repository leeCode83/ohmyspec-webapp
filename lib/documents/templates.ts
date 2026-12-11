import type { DocumentType } from "./queries";

/**
 * Six English skeleton bodies (spec decision 12) mapped to the existing
 * `documents.type` CHECK vocabulary. Headings only — users fill in the
 * content; Blank is empty; Diagram ships one small working Mermaid block
 * so the inline rendering is discoverable immediately.
 */
export const TEMPLATE_MARKDOWN: Record<DocumentType, string> = {
  spec: `# Software Requirements Specification

## 1. Introduction

### 1.1 Purpose

### 1.2 Scope

### 1.3 Definitions and Acronyms

## 2. Overall Description

### 2.1 Product Perspective

### 2.2 User Classes

### 2.3 Assumptions and Dependencies

## 3. Functional Requirements

### 3.1

## 4. Non-Functional Requirements

### 4.1 Performance

### 4.2 Security

## 5. Acceptance Criteria
`,
  urs: `# User Requirements Specification

## 1. Stakeholders

## 2. User Needs

## 3. User Stories

## 4. Use Cases

### UC-1

## 5. Constraints
`,
  plan: `# Project Plan

## 1. Overview

## 2. Milestones

## 3. Scope

## 4. Team and Roles

## 5. Risks

## 6. Timeline
`,
  tasks: `# Task Breakdown

## 1. Backlog

- [ ] Task 1
- [ ] Task 2

## 2. In Progress

## 3. Done
`,
  diagram: `# Diagrams

## Architecture

\`\`\`mermaid
flowchart LR
  A[Client] --> B[API]
  B --> C[(Database)]
\`\`\`

## Notes
`,
  blank: ``,
};

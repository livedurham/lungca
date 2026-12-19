type Approval = {
  record: string
  approvedOn: string
  effectiveFrom: string
  effectiveThrough: string | null
}

export type Guideline = {
  id: string
  checkedOn: string
  sha256: string
  approval: Approval | null
}

export function calendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

export function validateGuidelines(guidelines: Guideline[]) {
  const ids = new Set<string>()
  for (const item of guidelines) {
    if (!/^SKH-LUNGCA-\d{4}\.0[1-4](?:-R\d{2})?(?:-DRAFT)?$/.test(item.id) ||
        ids.has(item.id) || !calendarDate(item.checkedOn) || !/^[a-f0-9]{64}$/.test(item.sha256)) {
      throw new Error('Invalid guideline entry: ' + item.id)
    }
    ids.add(item.id)
    const review = item.approval
    if ((review === null) !== item.id.endsWith('-DRAFT')) {
      throw new Error('Guideline status does not agree with its version ID: ' + item.id)
    }
    if (review && (
      !review.record.trim() ||
      !calendarDate(review.approvedOn) ||
      !calendarDate(review.effectiveFrom) ||
      item.checkedOn > review.approvedOn ||
      review.approvedOn > review.effectiveFrom ||
      (review.effectiveThrough !== null &&
        (!calendarDate(review.effectiveThrough) || review.effectiveThrough < review.effectiveFrom))
    )) throw new Error('Invalid approval or effective dates: ' + item.id)
  }

  const approved = guidelines.filter(item => item.approval !== null)
    .sort((left, right) => left.approval!.effectiveFrom.localeCompare(right.approval!.effectiveFrom))
  for (let i = 1; i < approved.length; i++) {
    const previous = approved[i - 1].approval!
    const current = approved[i].approval!
    if (previous.effectiveThrough === null || previous.effectiveThrough >= current.effectiveFrom) {
      throw new Error('Overlapping guideline dates: ' + approved[i].id)
    }
  }
}

export function guidelineOn(guidelines: Guideline[], date: string): Guideline | undefined {
  if (!calendarDate(date)) return
  return guidelines.find(({approval}) => approval !== null &&
    approval.effectiveFrom <= date &&
    (approval.effectiveThrough === null || date <= approval.effectiveThrough))
}

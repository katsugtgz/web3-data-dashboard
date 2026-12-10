type CardText = { summary:string; steps:readonly string[] };

export function cardContentChanged(before: CardText, after: CardText): boolean {
  return before.summary !== after.summary || before.steps.length !== after.steps.length ||
    before.steps.some((step,index) => step !== after.steps[index]);
}

export declare const fonts: {
  readonly regular: string;
  readonly bold: string;
};

type Step = readonly [fontSize: number, lineHeight: number];

export declare const typeScale: {
  readonly display: Step;
  readonly title: Step;
  readonly "sheet-title": Step;
  readonly "body-lg": Step;
  readonly body: Step;
  readonly "body-compact": Step;
  readonly caption: Step;
  readonly overline: Step;
  readonly ticket: Step;
  readonly "admin-title": Step;
  readonly "admin-section": Step;
  readonly "admin-header": Step;
  readonly "admin-chip": Step;
};

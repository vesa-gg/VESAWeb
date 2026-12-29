import { Directive, ElementRef, effect, inject, input } from '@angular/core';

/**
 * Sets an input's value like `[value]`, without wiping one being edited. A
 * half-filled date or time reads as '', and writing that '' back would empty
 * the rest of the box.
 */
@Directive({ selector: 'input[appFieldValue]' })
export class FieldValueDirective {
  readonly appFieldValue = input.required<string>();

  constructor() {
    const element: HTMLInputElement = inject(ElementRef).nativeElement;
    effect(() => {
      const value = this.appFieldValue();
      if (element.value !== value) element.value = value;
    });
  }
}

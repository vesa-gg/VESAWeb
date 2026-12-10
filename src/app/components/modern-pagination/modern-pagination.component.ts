import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';


@Component({
    selector: 'app-modern-pagination',
    imports: [],
    templateUrl: './modern-pagination.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './modern-pagination.component.css'
})
export class ModernPaginationComponent {
  @Input() page = 1;
  @Input() totalPages = 1;
  @Output() pageChange = new EventEmitter<number>();

  prev() {
    if (this.page > 1) this.pageChange.emit(this.page - 1);
  }
  next() {
    if (this.page < this.totalPages) this.pageChange.emit(this.page + 1);
  }
}

import { Component, ChangeDetectorRef, inject, ElementRef, Input, model, viewChild } from "@angular/core";
import type Quill from "quill";
import { richPrefix, validRich } from "../../../../back/src/models/rich";

@Component({
  selector: "rich-editor",
  template: `
    {{caption}}
    <div class="editor-frame"><div #host></div></div>
    @if (failed) { <small role="alert">No se pudo cargar el editor. Recarga la página.</small> }
    @if (!valid()) { <small role="alert">Máximo {{limit}} caracteres.</small> }
  `,
})
export class RichEditor {
  @Input() caption = "";
  @Input() limit = 2000;
  value = model.required<string>();
  host = viewChild.required<ElementRef<HTMLElement>>("host");
  editor?: Quill;
  private cd = inject(ChangeDetectorRef);
  failed = false;
  private destroyed = false;
  private current?: string;

  valid() { return validRich(this.value(), this.limit, true); }

  ngOnChanges() {
    const editor = this.editor;
    const value = this.value();
    if (!editor || value === this.current) return;
    this.current = value;
    if (value.startsWith(richPrefix)) {
      editor.setContents(editor.clipboard.convert({html: value.slice(richPrefix.length)}), "silent");
    } else {
      editor.setText(value, "silent");
    }
    editor.history.clear();
  }

  async ngAfterViewInit() {
    try {
      const {default: Quill} = await import("quill");
      if (this.destroyed) return;
      const editor = this.editor = new Quill(this.host().nativeElement, {
        theme: "snow",
        formats: ["bold", "italic", "underline", "strike", "list"],
        modules: { toolbar: [
          ["bold", "italic", "underline", "strike"],
          [{list: "ordered"}, {list: "bullet"}], ["clean"],
        ] },
      });
      editor.root.setAttribute("aria-label", this.caption);
      editor.root.setAttribute("role", "textbox");
      editor.root.setAttribute("aria-multiline", "true");
      const labels = ["Negrita", "Cursiva", "Subrayado", "Tachado", "Lista numerada", "Lista con viñetas", "Quitar formato"];
      editor.container.parentElement!.querySelectorAll("button").forEach((button, i) => {
        button.title = labels[i];
        button.setAttribute("aria-label", labels[i]);
      });
      this.ngOnChanges();
      editor.on("text-change", () => {
        this.current = editor.getText().trim() ? richPrefix + editor.getSemanticHTML().replaceAll("&nbsp;", " ") : "";
        this.value.set(this.current);
      });
    } catch {
      this.failed = true;
      this.cd.markForCheck();
    }
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.editor?.off("text-change");
  }
}

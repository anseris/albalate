import { Pipe, PipeTransform } from "@angular/core";
import { richPrefix } from "../../../../back/src/models/rich";

@Pipe({name: "richText"})
export class RichTextPipe implements PipeTransform {
  transform(value = "") {
    if (value.startsWith(richPrefix)) return value.slice(richPrefix.length);
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replace(/\r?\n/g, "<br>");
  }
}

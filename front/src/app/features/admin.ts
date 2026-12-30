import { RichEditor } from "./rich-editor";
import { validRich } from "../../../../back/src/models/rich";
import { isVideo } from "../media";
import { PaymentList } from "./payment-list";
import { capacityFor, guestCounts, type Mode } from "../../../../back/src/models/pricing";
import { ChangeDetectorRef, inject } from "@angular/core";
import { NgTemplateOutlet } from "@angular/common";
import { Component, Input, HostListener, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { api, deadline } from "../core/api";

@Component({
  selector: "admin-page",
  imports: [FormsModule, NgTemplateOutlet, PaymentList, RichEditor],
  templateUrl: "./admin.html",
  styleUrl: "./admin.scss",
})
export class AdminPage {
  readonly isVideo = isVideo;
  private targets = new WeakMap<string[], { group: string; index: number }>();
  feedback = new WeakMap<string[], string>();
  private trackGalleries() {
    this.targets.set(this.draft.covers, { group: "covers", index: 0 });
    for (const group of ["rooms", "places", "stays"]) {
      this.draft[group].forEach((item: any, index: number) =>
        this.targets.set(item.images, { group, index }),
      );
    }
    this.feedback = new WeakMap();
  }

  @Input() bookings: any[] = [];
  @Input() gatewayReady = false;
  @Input() mailReady = false;
  private cd = inject(ChangeDetectorRef);
  private timer = setInterval(() => this.updateBookings(), 15000);
  ngOnDestroy() {
    clearInterval(this.timer);
  }
  get unread() {
    return this.bookings.filter((b) => b.unread).length;
  }
  async updateBookings() {
    try {
      this.bookings = await api("notifications");
      this.cd.markForCheck();
    } catch (e: any) {
      if (e.status === 401 || e.status === 403) {
        clearInterval(this.timer);
        this.handleFailure(e);
        this.cd.markForCheck();
      }
    }
  }
  deadline = deadline;
  confirmationDeadline(paidAt: string) {
    return deadline(new Date(Date.parse(paidAt) + 12 * 3600000).toISOString());
  }
  async resend(id: string) {
    this.busy.set(true);
    this.error.set("");
    this.notice.set("");
    try {
      await api("resend", { id });
      await this.updateBookings();
      this.notice.set("Correo de prerreserva enviado.");
    } catch (e: any) {
      this.handleFailure(e);
    } finally {
      this.busy.set(false);
    }
  }
  focused = "";
  openBooking(id: string) {
    this.select(6);
    this.focused = id;
    this.cd.detectChanges();
    document
      .getElementById("booking-" + id)
      ?.scrollIntoView({ block: "center" });
  }
  async resendConfirmation(id: string) {
    this.busy.set(true);
    this.error.set("");
    this.notice.set("");
    try {
      const response = await api("resend-confirmation", { id });
      this.confirmationNotice(response.mail);
    } catch (e: any) {
      this.handleFailure(e);
    } finally {
      await this.updateBookings();
      this.busy.set(false);
    }
  }
  confirmationNotice(mail: string) {
    if (mail === "sent")
      this.notice.set("Reserva confirmada. Correo enviado al huésped.");
    else
      this.error.set(
        "La reserva está confirmada, pero el correo no se ha enviado. Puedes reenviarlo desde la ficha.",
      );
  }
  manualMethods: Record<string,string> = {};
  composer = {id: "", subject: "", message: ""};
  compose(id = "") {
    this.composer = {id, subject: "", message: ""};
    this.error.set("");
    this.notice.set("");
  }
  async sendBookingMail(id: string, cancellation = false) {
    if (this.busy()) return;
    if (cancellation && !window.confirm("¿Has gestionado el reembolso? Se enviará al huésped la confirmación con un plazo de devolución de 48 a 72 horas. Este botón no realiza el reembolso.")) return;
    if (!cancellation && (!this.composer.subject.trim() || !validRich(this.composer.message,4000))) {
      this.error.set("Escribe un asunto y un mensaje de hasta 4000 caracteres.");
      return;
    }
    this.busy.set(true);
    this.error.set("");
    this.notice.set("");
    try {
      const {mail} = cancellation ? await api("confirm-cancellation",{id}) :
        await api("booking-message",this.composer);
      if (mail === "sent") {
        if (!cancellation) this.compose();
        this.notice.set(cancellation ? "Cancelación confirmada y correo enviado." : "Correo enviado al titular.");
      } else {
        this.error.set((cancellation ? "Cancelación confirmada. " : "") + "No se pudo enviar el correo. Revisa la configuración y vuelve a intentarlo.");
      }
      await this.updateBookings();
    } catch (e: any) {
      this.handleFailure(e);
    } finally {
      this.busy.set(false);
    }
  }
  async review(id: string, confirm = false) {
    if (
      confirm &&
      !window.confirm(
        "¿Has recibido el pago? Se confirmará la reserva y se enviará al huésped un correo con un enlace privado a los detalles.",
      )
    )
      return;
    this.busy.set(true);
    try {
      this.error.set("");
      this.notice.set("");
      const response = await api("review", { id, confirm, manualMethod: this.manualMethods[id] });
      if (confirm) this.confirmationNotice(response.mail);
      await this.updateBookings();
    } catch (e: any) {
      this.handleFailure(e);
    } finally {
      this.busy.set(false);
    }
  }

  @Input() set site(value: any) {
    this.draft = {
      roomsTitle: "Nuestras estancias",
      placesTitle: "Descubre el entorno",
      ratesTitle: "Tarifas por temporada",
      contactTitle: "Cómo llegar",
      footer: "· Imágenes y datos de muestra",
      ...structuredClone(value),
    };
    this.saved = JSON.stringify(this.draft);
    this.trackGalleries();
  }
  draft: any;
  saved = "";
  menu = [
    "Portada",
    "Tipo de estancia",
    "Estancias",
    "Entorno",
    "Tarifas",
    "Contacto y mapa",
    "Reservas",
    "Pagos",
    "Listado de pagos",
    "Condiciones de cancelación",
    "Capacidad de huéspedes",
  ];
  tab = 0;
  busy = signal(false);
  error = signal("");
  notice = signal("");
  get list() {
    return this.tab === 2
      ? this.draft.rooms
      : this.tab === 3
        ? this.draft.places
        : this.draft.rates;
  }
  get dirty() {
    return this.saved !== JSON.stringify(this.draft);
  }
  @HostListener("window:beforeunload", ["$event"])
  guard(event: BeforeUnloadEvent) {
    if (this.dirty || this.busy()) event.preventDefault();
  }
  select(i: number) {
    this.tab = i;
    this.focused = "";
    if (i === 6 || i === 8) this.updateBookings();
    this.notice.set("");
    this.error.set("");
    window.scrollTo(0, 0);
  }
  reset() {
    if (confirm("¿Descartar todos los cambios sin guardar?")) {
      this.draft = JSON.parse(this.saved);
      this.trackGalleries();
      this.error.set("");
    }
  }
  remove(i: number) {
    if (confirm("¿Quitar este elemento?")) this.list.splice(i, 1);
  }
  months = Array.from({ length: 12 }, (_, i) =>
    new Date(2024, i, 1).toLocaleString("es", { month: "long" }),
  );
  monthOf(value: number) {
    return Math.floor(value / 100);
  }
  daysIn(month: number) {
    return Array.from(
      { length: new Date(2024, month, 0).getDate() },
      (_, i) => i + 1,
    );
  }
  changeMonth(r: any, key: string, m: number) {
    r[key] = 100 * m + Math.min(r[key] % 100, this.daysIn(m).length);
  }
  async attach(input: HTMLInputElement, images: string[]) {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!files.length || this.busy()) return;
    this.notice.set("");
    this.feedback.set(images, "Subiendo archivos…");
    const uploaded: string[] = [];
    let message = "";
    this.busy.set(true);
    this.error.set("");
    try {
      for (const file of files) {
        const video = ["video/mp4", "video/webm"].includes(file.type);
        let blob: Blob | null = file;
        if (video) {
          if (file.size > 50 * 1024 * 1024)
            throw Error("El vídeo supera los 50 MB.");
          const player = document.createElement("video");
          const local = URL.createObjectURL(file);
          try {
            await new Promise<void>((resolve, reject) => {
              player.muted = true;
            player.preload = "auto";
              player.onloadeddata = () =>
                player.videoWidth
                  ? resolve()
                  : reject(Error("Falta la pista de vídeo."));
              player.onerror = () =>
                reject(
                  Error(
                    "No se puede reproducir este vídeo. Usa MP4 (H.264) o WebM.",
                  ),
                );
              player.src = local;
            });
          } finally {
            URL.revokeObjectURL(local);
          }
        } else {
          const bitmap = await createImageBitmap(file);
          const scale = Math.min(
            1,
            2400 / Math.max(bitmap.width, bitmap.height),
          );
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          canvas
            .getContext("2d")!
            .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          bitmap.close();
          blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/webp", 0.88),
          );
          if (!blob || blob.type !== "image/webp")
            throw Error("El navegador no pudo convertir la foto a WebP.");
          if (blob.size > 8388608)
            throw Error("La foto supera 8 MB tras la conversión.");
        }
        const response = await fetch(video ? "/api/videos" : "/api/images", {
          method: "POST",
          body: blob,
        });
        if (response.status === 401 || response.status === 403)
          throw Object.assign(
            Error("Vuelve a iniciar sesión para adjuntar archivos."),
            { status: response.status },
          );
        if (!response.ok)
          throw Error("Error de subida (" + response.status + ").");
        const { url } = await response.json();
        if (!video) {
          const preview = new Image();
          preview.src = url;
          await preview.decode();
        }
        uploaded.push(url);
      }
    } catch (e: any) {
      if (e.status) this.handleFailure(e);
      message =
        e.name === "InvalidStateError" || e.name === "EncodingError"
          ? "No se pudo leer la imagen. Usa JPG, PNG o WebP."
          : e.message;
    }
    try {
      if (uploaded.length) {
        // Keep the original gallery, but show the new photo on the public card.
        images.unshift(...uploaded);
        const target = this.targets.get(images);
        if (target) {
          const saved = JSON.parse(this.saved);
          const { group, index } = target;
          const item = group === "covers" ? null : saved[group][index];
          const previous = item ? item.images : saved.covers;
          const published = [...images];
          await api("gallery", {
            group,
            index,
            name: item?.name,
            previous,
            images: published,
          });
          if (item) item.images = published;
          else saved.covers = published;
          this.saved = JSON.stringify(saved);
          this.feedback.set(images, "Galería guardada y publicada.");
        } else {
          this.feedback.set(
            images,
            "Archivos adjuntos. Pulsa Guardar cambios para publicar la ficha nueva.",
          );
        }
      }
    } catch (e: any) {
      this.handleFailure(e);
      message = "Galería pendiente de guardar. " + e.message;
    } finally {
      if (message) {
        this.feedback.set(images, message);
        this.error.set(message);
      }
      this.busy.set(false);
    }
  }
  reauth = signal(false);
  email = "";
  password = "";
  retrySave = false;
  handleFailure(e: any, retry = false) {
    this.error.set(e.message);
    if (e.status === 401 || e.status === 403) {
      this.retrySave = retry;
      this.reauth.set(true);
      window.scrollTo(0, 0);
    }
  }
  async reconnect() {
    this.busy.set(true);
    try {
      await api("auth", {
        email: this.email,
        password: this.password,
        adminOnly: true,
      });
      this.reauth.set(false);
      clearInterval(this.timer);
      this.timer = setInterval(() => this.updateBookings(), 15000);
      this.error.set("");
      if (this.retrySave) await this.save();
      else this.notice.set("Sesión recuperada. Repite la operación.");
    } catch (e: any) {
      this.error.set(e.message);
    } finally {
      this.password = "";
      this.busy.set(false);
    }
  }

  rentalTypes = [
    { key: "day", label: "Alquiler de la casa entera", unit: "noche" },
    { key: "hour", label: "Alquiler por horas", unit: "hora" },
  ] as const;
  counts(mode: Mode) {
    return guestCounts(capacityFor(this.draft, mode));
  }
  addRate() {
    this.draft.rates.push({
      name: "",
      start: 101,
      end: 1231,
      day: { weekday: [], weekend: [] },
      hour: { weekday: [], weekend: [] },
      discounts: [],
    });
  }
  async save() {
    const d = this.draft;
    if (this.rentalTypes.some(type => !this.counts(type.key).length)) {
      this.select(10);
      this.error.set("Indica una capacidad de entre 1 y 100 huéspedes en cada modalidad, sin decimales.");
      return;
    }
    const sections = [[d.subtitle], d.stays.flatMap((r: any) => [r.description, r.detail]),
      d.rooms.map((r: any) => r.description), d.places.flatMap((r: any) => [r.description, r.detail])];
    const invalid = sections.findIndex(fields => fields.some((v: string) => !validRich(v)));
    if (invalid >= 0) {
      this.select(invalid);
      this.error.set("Completa las descripciones con un máximo de 2000 caracteres por campo.");
      return;
    }
    if (!d.cancellationMessage.trim() || d.cancellationMessage.length > 100 ||
        !validRich(d.cancellationPolicy, 4000)) {
      this.select(9);
      this.error.set("Completa el mensaje principal (máximo 100 caracteres) y las condiciones (máximo 4000).");
      return;
    }
    if (!validRich(d.instructions.notes, 4000, true)) {
      this.select(7);
      this.error.set("Las indicaciones de pago admiten hasta 4000 caracteres.");
      return;
    }
    const inst = this.draft.instructions;
    if (
      !Number.isInteger(inst.days) ||
      inst.days < 1 ||
      inst.days > 365 ||
      !inst.bizum.trim() ||
      !inst.iban.trim()
    ) {
      this.select(7);
      this.error.set(
        "Indica un plazo de 1 a 365 días, el teléfono de Bizum y la cuenta de transferencia.",
      );
      return;
    }
    if (!this.draft.rentals.day && !this.draft.rentals.hour) {
      this.select(1);
      this.error.set("Mantén al menos un tipo de estancia disponible.");
      return;
    }
    if (
      this.draft.stays.some(
        (r: any) =>
          !r.name.trim() ||
          !r.description.trim() ||
          !r.detail.trim() ||
          !r.images.length ||
          [...r.included, ...r.excluded].some((v: string) => !v.trim()),
      )
    ) {
      this.select(1);
      this.error.set(
        "Completa los textos y añade al menos un archivo por tipo de estancia. Rellena o quita los elementos vacíos.",
      );
      return;
    }
    for (const rate of this.draft.rates) {
      for (const type of this.rentalTypes) {
        if (!this.draft.rentals[type.key]) continue;
        const counts = this.counts(type.key);
        const missing = counts.findIndex(
          (_, i) =>
            !(rate[type.key].weekday[i] > 0 && rate[type.key].weekend[i] > 0),
        );
        if (missing >= 0) {
          this.select(4);
          this.error.set(
            "Completa los precios de " +
              type.label.toLowerCase() +
              " para " +
              counts[missing] +
              " huéspedes en " +
              (rate.name || "la nueva temporada") +
              ".",
          );
          window.scrollTo(0, 0);
          return;
        }
      }
    }
    this.busy.set(true);
    this.error.set("");
    const snapshot = JSON.stringify(this.draft);
    try {
      await api("site", this.draft);
      this.saved = snapshot;
      this.trackGalleries();
      this.notice.set("Cambios publicados");
      window.scrollTo(0, 0);
    } catch (e: any) {
      this.handleFailure(e, true);
    } finally {
      this.busy.set(false);
    }
  }
  togglePayments(enabled: boolean) {
    const settings = this.draft.payments;
    settings.enabled = enabled;
    if (enabled && !settings.card && !settings.bizum)
      settings.card = settings.bizum = true;
  }
  async cancel(id: string, simulation = false) {
    if (
      !confirm(
        simulation
          ? "¿Eliminar esta prueba de pago?"
          : "¿Cancelar esta reserva y liberar las fechas?",
      )
    )
      return;
    this.busy.set(true);
    this.error.set("");
    try {
      await api("cancel", { id });
      this.bookings = this.bookings.filter((b) => b._id !== id);
      this.notice.set(simulation ? "Prueba eliminada" : "Reserva cancelada");
    } catch (e: any) {
      this.handleFailure(e);
    } finally {
      this.busy.set(false);
    }
  }
}

import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type {
  Contact,
  ContactCreateParams,
  ContactListParams,
  ContactUpdateParams,
  ListResponse,
} from "../types";
import { APIResource } from "./resource";

/** The people who called, texted or wrote to you, and the ones you add. */
export class Contacts extends APIResource {
  /**
   * Add a contact with a `phone`, an `email` or both. When you already have them, nothing is
   * written: the existing contact comes back unchanged, with `created: false` (it matches on the
   * phone number first, then the email). Use {@link update} to change it.
   */
  create(body: ContactCreateParams, options?: RequestOptions): APIPromise<Contact> {
    return this._client.request("contacts.create", { body, options });
  }

  /**
   * Your contacts (your organisation's, in one), newest first. `search` matches part of a name,
   * an email address or a tag, or at least three digits of the number. Lists leave out `notes`.
   */
  list(
    query: ContactListParams = {},
    options?: RequestOptions,
  ): PagePromise<Contact, ListResponse<Contact>> {
    return this._client.requestPage("contacts.list", { query, options });
  }

  /** A contact, with its `notes`. `sms_opted_out` is true after they replied STOP. */
  get(contactId: number, options?: RequestOptions): APIPromise<Contact> {
    return this._client.request("contacts.get", { params: { contact_id: contactId }, options });
  }

  /**
   * Change a contact. Only the fields you set are sent; null clears one (`tags` replaces the
   * whole list). The phone number and a STOP can't be changed.
   */
  update(
    contactId: number,
    body: ContactUpdateParams,
    options?: RequestOptions,
  ): APIPromise<Contact> {
    return this._client.request("contacts.update", {
      params: { contact_id: contactId },
      body,
      options,
    });
  }

  /**
   * Delete a contact with its messages and notes, for good (calls stay in your call list). In an
   * organisation, the key's owner must be an organisation admin.
   */
  delete(contactId: number, options?: RequestOptions): APIPromise<void> {
    return this._client.request("contacts.delete", {
      params: { contact_id: contactId },
      options,
    });
  }
}

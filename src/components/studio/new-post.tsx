"use client";

import { useState, type FormEvent } from "react";
import { PLATFORMS, postJobSchema, type Platform, type PostJob } from "../../shared/studio";
import { studioApi } from "./api";

const JOB_LABELS: Record<PostJob, string> = {
  launch: "Launch: something new people can use",
  case: "Case: what happened for one customer",
  hiring: "Hiring: find one specific person",
  sales: "Sales: one concrete offer",
  expertise: "Expertise: know-how from your work",
  update: "Update: what happened recently",
};

export function NewPostForm({ brands }: { brands: { id: string; name: string }[] }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { post } = await studioApi.createPost({
        brandId: String(form.get("brandId")),
        platform: String(form.get("platform")) as Platform,
        job: String(form.get("job")) as PostJob,
        idea: String(form.get("idea") ?? "").trim(),
      });
      window.location.assign(`/studio/post/${post.id}`);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="studio-card" aria-labelledby="studio-new-post-title">
      <h2 id="studio-new-post-title">New post</h2>
      <form className="studio-form" style={{ marginTop: 12 }} onSubmit={event => void submit(event)}>
        <div className="studio-form-row">
          <label>Brand<select name="brandId" required>{brands.map(brand => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>
          <label>Platform<select name="platform" required>{Object.entries(PLATFORMS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Job<select name="job" required>{postJobSchema.options.map(job => <option key={job} value={job}>{JOB_LABELS[job]}</option>)}</select></label>
        </div>
        <label>Idea<textarea name="idea" required maxLength={2000} placeholder="What is this post about, in your own words?" /></label>
        {error && <p className="studio-alert" role="alert">{error}</p>}
        <div><button className="button primary" type="submit" disabled={busy}>New post</button></div>
      </form>
    </section>
  );
}

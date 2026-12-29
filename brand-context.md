# Brand Context (Deprecated — moved to the Brand Registry)

هذا الملف لم يعد مصدر بيانات البراند. مصدر الحقيقة الوحيد لكل براند أصبح:

- `studio/clients/{client_id}/brand-profile.json` — الهوية، النبرة، الألوان، الـ CTA، وقواعد التواصل.
- `studio/clients/{client_id}/pronunciation.json` — النطق الصوتي للأسماء والمصطلحات.

البراندات الحالية: `ace-gear` و `am-elixir`.

ملاحظات تشغيلية:
- عنوان InstaPay (IPA) يُقرأ فقط من متغير البيئة `INSTAPAY_IPA` في Vercel — لا تكتب أي عنوان افتراضي هنا أو في الكود.
- الأسعار والمخزون تُقرأ فقط من Supabase (`v_ops_inventory`, `v_ops_catalog_rich`, `v_ops_dashboard`).

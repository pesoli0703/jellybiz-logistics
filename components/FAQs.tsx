import React from 'react'
import { faqs } from '../lib/content'

export default function FAQs(){
  return (
    <section id="faqs">
      <h2 className="text-2xl font-semibold text-jellynav mb-4">Frequently asked questions</h2>
      <div className="grid gap-4">
        {faqs.map((f,i)=>(
          <div key={i} className="bg-white border rounded-md p-4">
            <div className="font-semibold">{f.q}</div>
            <div className="mt-2 text-gray-700">{f.a}</div>
          </div>
        ))}
      </div>
    </section>
  )
}

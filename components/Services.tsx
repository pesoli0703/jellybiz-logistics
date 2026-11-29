import React from 'react'
import { waLink } from '../lib/site'
import { services } from '../lib/content'

function waLinkFor(serviceTitle: string) {
  return waLink(
    `Hello Jellybiz Logistics, I would like to request the ${serviceTitle} service. Please let me know availability and rates.`
  )
}

export default function Services(){
  return (
    <section id="services">
      <h2 className="text-2xl font-semibold text-jellynav mb-6">Delivery Solutions for Everyday Business</h2>
      <div className="grid md:grid-cols-3 gap-6">
        {services.map(s => (
          <div key={s.id} className="bg-white border rounded-md p-5 shadow-sm">
            <h3 className="font-semibold text-lg text-jellynav">{s.title}</h3>
            <p className="mt-2 text-gray-600">{s.desc}</p>
            <div className="mt-4">
              <a href={waLinkFor(s.title)} className="inline-flex items-center px-4 py-2 bg-jellyblue text-white rounded-md">Request This Service</a>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

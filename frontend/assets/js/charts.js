async function loadHistory(){

    const res = await fetch("/history");
    const data = await res.json();

    let scores = data.map(d => d.percent);

    const ctx = document.getElementById("chart");

    new Chart(ctx, {
        type: 'line',
        data: {
            labels: scores.map((_,i)=>i),
            datasets: [{
                label: 'پیشرفت',
                data: scores,
                borderColor: '#fff'
            }]
        }
    });
}
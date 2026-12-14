def predict(scores):

    if len(scores) == 0:
        return 0

    avg = sum(scores) / len(scores)

    if len(scores) >= 2:
        trend = scores[-1] - scores[0]
    else:
        trend = 0

    prediction = avg + (trend * 0.3)

    if prediction > 100:
        prediction = 100

    if prediction < 0:
        prediction = 0

    return round(prediction, 1)